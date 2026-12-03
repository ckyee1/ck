// Send a WhatsApp message on behalf of a signed-in staff member. Server enforces the rules; the UI only mirrors them.
//   { conversation_id, text }         free text, only inside the 24 h window
//   { conversation_id, template_id }  approved template, any time
//   { retry_message_id }              re-send a failed outbound message
// Secrets: WA_ACCESS_TOKEN, WA_PHONE_NUMBER_ID, optional WA_GRAPH_VERSION.
// WA_SEND_MODE=stub marks messages "sent" without calling Meta (dev only). With no credentials and no stub mode,
// the message is stored as failed ("WhatsApp not configured"), never silently dropped.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const url = Deno.env.get('SUPABASE_URL')!
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const GRAPH = `https://graph.facebook.com/${Deno.env.get('WA_GRAPH_VERSION') ?? 'v21.0'}`
const WINDOW_MS = 24 * 3600e3

const cors = {
  'Access-Control-Allow-Origin': '*', // auth is the JWT, not the origin
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

// deno-lint-ignore no-explicit-any
type Json = any

async function deliver(messageId: string, phone: string, payload: Json) {
  const token = Deno.env.get('WA_ACCESS_TOKEN')
  const phoneId = Deno.env.get('WA_PHONE_NUMBER_ID')
  let patch: Record<string, string | null>
  if (Deno.env.get('WA_SEND_MODE') === 'stub') {
    patch = { status: 'sent', wa_message_id: 'stub-' + crypto.randomUUID(), error: null }
  } else if (!token || !phoneId) {
    patch = { status: 'failed', error: 'WhatsApp not configured' }
  } else {
    try {
      const res = await fetch(`${GRAPH}/${phoneId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', to: phone.replace('+', ''), ...payload }),
      })
      const j = await res.json().catch(() => ({}))
      patch = res.ok && j.messages?.[0]?.id
        ? { status: 'sent', wa_message_id: j.messages[0].id, error: null }
        : { status: 'failed', error: j.error?.message ?? `HTTP ${res.status}` }
    } catch (e) {
      patch = { status: 'failed', error: String(e instanceof Error ? e.message : e) }
    }
  }
  await db.from('messages').update(patch).eq('id', messageId)
  return patch
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'method not allowed' })

  // Who is calling? (verify_jwt already checked the signature; we still need the user id.)
  const auth = req.headers.get('authorization') ?? ''
  const { data: u } = await createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } }).auth.getUser()
  if (!u.user) return reply(401, { error: 'not signed in' })
  const prof = await db.from('profiles').select('active,role').eq('user_id', u.user.id).maybeSingle()
  if (!prof.data?.active) return reply(403, { error: 'account not active' })
  // Agents may not reply in a conversation assigned to someone else; leads/admins may.
  const blocked = (assignee: string | null) => !!assignee && assignee !== u.user.id && prof.data!.role === 'agent'

  const body: Json = await req.json().catch(() => ({}))

  // Retry: re-claim the failed row atomically so two clicks cannot send twice.
  if (body.retry_message_id) {
    const old = await db.from('messages').select('id,conversation_id,type,body,raw,status,direction').eq('id', body.retry_message_id).maybeSingle()
    if (!old.data || old.data.direction !== 'out' || old.data.status !== 'failed') return reply(409, { error: 'only a failed message can be retried' })
    const conv = await db.from('conversations').select('last_inbound_at,assignee,contacts(phone)').eq('id', old.data.conversation_id).single()
    if (blocked(conv.data!.assignee)) return reply(403, { error: 'conversation is assigned to someone else' })
    // deno-lint-ignore no-explicit-any
    const phone = (conv.data as any).contacts.phone as string
    if (old.data.type === 'text' && !windowOpen(conv.data!.last_inbound_at)) return reply(409, { error: 'reply window closed: send a template instead' })
    const claimed = await db.from('messages').update({ status: 'sending', error: null, sent_by: u.user.id }).eq('id', old.data.id).eq('status', 'failed').select('id')
    if (!claimed.data?.length) return reply(409, { error: 'already being retried' })
    const payload = old.data.type === 'template'
      ? templatePayload(old.data.raw.template.name, old.data.raw.template.language, old.data.raw.template.params ?? [])
      : { type: 'text', text: { body: old.data.body } }
    const r = await deliver(old.data.id, phone, payload)
    return reply(200, { message_id: old.data.id, ...r })
  }

  const conv = await db.from('conversations').select('id,last_inbound_at,assignee,contacts(phone)').eq('id', body.conversation_id ?? '').maybeSingle()
  if (!conv.data) return reply(404, { error: 'conversation not found' })
  if (blocked(conv.data.assignee)) return reply(403, { error: 'conversation is assigned to someone else' })
  // deno-lint-ignore no-explicit-any
  const phone = (conv.data as any).contacts.phone as string

  let row: Json
  let payload: Json
  if (body.template_id) {
    const t = await db.from('wa_templates').select('name,language,body,approval_state').eq('id', body.template_id).maybeSingle()
    if (!t.data || t.data.approval_state !== 'approved') return reply(409, { error: 'template is not approved' })
    const need = Math.max(0, ...[...t.data.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])))
    const params: string[] = Array.isArray(body.params) ? body.params.map((p: unknown) => String(p ?? '').trim()) : []
    if (params.length < need || params.slice(0, need).some((p) => !p)) return reply(400, { error: `this template needs ${need} value${need === 1 ? '' : 's'}` })
    const used = params.slice(0, need)
    // The stored body is what the customer sees, so the placeholders are filled in.
    row = {
      type: 'template',
      body: t.data.body.replace(/\{\{(\d+)\}\}/g, (_: string, n: string) => used[Number(n) - 1]),
      raw: { template: { name: t.data.name, language: t.data.language, params: used } },
    }
    payload = templatePayload(t.data.name, t.data.language, used)
  } else if (typeof body.text === 'string' && body.text.trim()) {
    if (!windowOpen(conv.data.last_inbound_at)) return reply(409, { error: 'reply window closed: send a template instead' })
    row = { type: 'text', body: body.text.trim() }
    payload = { type: 'text', text: { body: row.body } }
  } else {
    return reply(400, { error: 'text or template_id required' })
  }

  const ins = await db.from('messages').insert({ conversation_id: conv.data.id, direction: 'out', status: 'sending', sent_by: u.user.id, ...row }).select('id').single()
  if (ins.error) return reply(500, { error: ins.error.message })
  const r = await deliver(ins.data.id, phone, payload)
  return reply(200, { message_id: ins.data.id, ...r })
})

function templatePayload(name: string, language: string, params: string[]) {
  const template: Json = { name, language: { code: language } }
  if (params.length) template.components = [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }]
  return { type: 'template', template }
}

function windowOpen(last: string | null) {
  return !!last && Date.now() - Date.parse(last) < WINDOW_MS
}
