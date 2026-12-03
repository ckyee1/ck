// Pull template names, bodies and approval state from Meta into wa_templates. Admin only.
// Secrets: WA_ACCESS_TOKEN, WA_BUSINESS_ACCOUNT_ID (the WABA id, not the phone number id), optional WA_GRAPH_VERSION.
// Without them the call says so and changes nothing. Templates with {{variables}} are stored but wa-send cannot fill
// variables yet, so use variable-free templates for now.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const url = Deno.env.get('SUPABASE_URL')!
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const GRAPH = `https://graph.facebook.com/${Deno.env.get('WA_GRAPH_VERSION') ?? 'v21.0'}`
const cors = {
  'Access-Control-Allow-Origin': '*', // auth is the JWT, not the origin
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

// deno-lint-ignore no-explicit-any
type Json = any
const STATE: Record<string, string> = { APPROVED: 'approved', REJECTED: 'rejected', PAUSED: 'paused', DISABLED: 'paused' }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'method not allowed' })

  const auth = req.headers.get('authorization') ?? ''
  const { data: u } = await createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } }).auth.getUser()
  if (!u.user) return reply(401, { error: 'not signed in' })
  const me = await db.from('profiles').select('active,role').eq('user_id', u.user.id).maybeSingle()
  if (!me.data?.active || me.data.role !== 'admin') return reply(403, { error: 'admin only' })

  const token = Deno.env.get('WA_ACCESS_TOKEN')
  const waba = Deno.env.get('WA_BUSINESS_ACCOUNT_ID')
  if (!token || !waba) return reply(409, { error: 'WhatsApp not configured (WA_ACCESS_TOKEN, WA_BUSINESS_ACCOUNT_ID)' })

  const rows: Json[] = []
  let next: string | null = `${GRAPH}/${waba}/message_templates?fields=name,language,status,components&limit=100`
  for (let page = 0; next && page < 20; page++) {
    const res = await fetch(next, { headers: { Authorization: `Bearer ${token}` } })
    const j = await res.json().catch(() => ({}))
    if (!res.ok) return reply(502, { error: j.error?.message ?? `Meta HTTP ${res.status}` })
    for (const t of j.data ?? []) {
      const bodyText = (t.components ?? []).find((c: Json) => c.type === 'BODY')?.text
      rows.push({ name: t.name, language: t.language, body: bodyText ?? '', approval_state: STATE[t.status] ?? 'pending', synced_at: new Date().toISOString() })
    }
    next = j.paging?.next ?? null
  }
  if (rows.length) {
    const up = await db.from('wa_templates').upsert(rows, { onConflict: 'name,language' })
    if (up.error) return reply(500, { error: up.error.message })
  }
  return reply(200, { ok: true, synced: rows.length })
})
