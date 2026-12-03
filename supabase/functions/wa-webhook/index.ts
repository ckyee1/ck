// WhatsApp Cloud API webhook.
// GET  = Meta subscription handshake.
// POST = events. Verify signature, store the raw payload FIRST, answer 200, then process in the background.
// Failed processing keeps the raw row (error set) so nothing is lost; replay by re-running process on that row.
//
// Secrets (supabase secrets set ...): WA_VERIFY_TOKEN, WA_APP_SECRET, WA_ACCESS_TOKEN, optional WA_GRAPH_VERSION.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const GRAPH = `https://graph.facebook.com/${Deno.env.get('WA_GRAPH_VERSION') ?? 'v21.0'}`
const MEDIA_TYPES = ['image', 'document', 'audio', 'video', 'sticker']
const RANK: Record<string, number> = { sending: 0, sent: 1, delivered: 2, read: 3 }

const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

async function validSignature(raw: string, header: string | null): Promise<boolean> {
  const secret = Deno.env.get('WA_APP_SECRET')
  if (!secret || !header?.startsWith('sha256=')) return false
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mac = hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(raw)))
  const given = header.slice(7)
  if (mac.length !== given.length) return false
  let diff = 0
  for (let i = 0; i < mac.length; i++) diff |= mac.charCodeAt(i) ^ given.charCodeAt(i)
  return diff === 0
}

// deno-lint-ignore no-explicit-any
type Json = any

async function downloadMedia(mediaId: string, messageId: string, filename?: string) {
  const token = Deno.env.get('WA_ACCESS_TOKEN')!
  const auth = { Authorization: `Bearer ${token}` }
  const metaRes = await fetch(`${GRAPH}/${mediaId}`, { headers: auth })
  if (!metaRes.ok) throw new Error(`media meta ${mediaId}: ${metaRes.status}`)
  const meta = await metaRes.json()
  const fileRes = await fetch(meta.url, { headers: auth })
  if (!fileRes.ok) throw new Error(`media file ${mediaId}: ${fileRes.status}`)
  const bytes = await fileRes.arrayBuffer()
  const sha256 = hex(await crypto.subtle.digest('SHA-256', bytes))
  const mime: string = meta.mime_type ?? 'application/octet-stream'
  const ext = (mime.split('/')[1] ?? 'bin').split(';')[0]
  const d = new Date()
  const path = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${messageId}/${mediaId}.${ext}`
  const up = await db.storage.from('wa-media').upload(path, bytes, { contentType: mime, upsert: true })
  if (up.error) throw new Error(`upload ${path}: ${up.error.message}`)
  const ins = await db.from('media').insert({
    message_id: messageId, storage_path: path, mime, size_bytes: bytes.byteLength, sha256, filename: filename ?? null,
  }).select('id').single()
  if (ins.error) throw new Error(`media row: ${ins.error.message}`)
  await runOcr(ins.data.id)
}

// A DB trigger turns image/PDF media into a proof; ask ocr-proof to read it. OCR failure never fails the message:
// the proof stays in the queue for manual entry and the agent can re-run OCR.
async function runOcr(mediaRowId: string) {
  try {
    const p = await db.from('proofs').select('id').eq('media_id', mediaRowId).maybeSingle()
    if (!p.data) return
    await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/ocr-proof`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ proof_id: p.data.id }),
    })
  } catch (e) {
    console.error('ocr trigger failed', e)
  }
}

async function handleMessage(m: Json, waName: string | undefined) {
  const phone = '+' + m.from
  const contactRow: Record<string, string> = { phone }
  if (waName) contactRow.wa_name = waName
  const contact = await db.from('contacts').upsert(contactRow, { onConflict: 'phone' }).select('id').single()
  if (contact.error) throw new Error(`contact: ${contact.error.message}`)

  const conv = await db.from('conversations').upsert({ contact_id: contact.data.id }, { onConflict: 'contact_id' }).select('id').single()
  if (conv.error) throw new Error(`conversation: ${conv.error.message}`)

  const sentAt = new Date(Number(m.timestamp) * 1000).toISOString()
  await db.from('conversations').update({ last_inbound_at: sentAt }).eq('id', conv.data.id)
    .or(`last_inbound_at.is.null,last_inbound_at.lt.${sentAt}`)

  const type: string = m.type ?? 'unknown'
  const body: string | null = m.text?.body ?? m[type]?.caption ?? null
  // Duplicate wa_message_id (Meta retry) is ignored here; media is still checked below.
  const ins = await db.from('messages').upsert(
    { conversation_id: conv.data.id, direction: 'in', wa_message_id: m.id, type, body, status: 'received', raw: m, created_at: sentAt },
    { onConflict: 'wa_message_id', ignoreDuplicates: true },
  )
  if (ins.error) throw new Error(`message: ${ins.error.message}`)
  const msg = await db.from('messages').select('id').eq('wa_message_id', m.id).single()
  if (msg.error) throw new Error(`message lookup: ${msg.error.message}`)

  if (MEDIA_TYPES.includes(type) && m[type]?.id) {
    const have = await db.from('media').select('id').eq('message_id', msg.data.id).limit(1)
    if (!have.data?.length) await downloadMedia(m[type].id, msg.data.id, m[type].filename)
  }
}

async function handleStatus(s: Json) {
  const cur = await db.from('messages').select('status').eq('wa_message_id', s.id).maybeSingle()
  if (!cur.data) return // status for a message we never stored (e.g. sent from another tool)
  const next: string = s.status
  const isFailed = next === 'failed'
  // Statuses can arrive out of order: never downgrade read -> delivered.
  if (!isFailed && (RANK[next] ?? -1) <= (RANK[cur.data.status] ?? -1)) return
  const patch: Record<string, string> = { status: next }
  if (isFailed) patch.error = s.errors?.[0]?.title ?? 'failed'
  await db.from('messages').update(patch).eq('wa_message_id', s.id)
}

async function process(payload: Json) {
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== 'messages') continue
      const v = change.value ?? {}
      const names = new Map<string, string>((v.contacts ?? []).map((c: Json) => [c.wa_id, c.profile?.name]))
      for (const m of v.messages ?? []) await handleMessage(m, names.get(m.from))
      for (const s of v.statuses ?? []) await handleStatus(s)
    }
  }
}

async function processStored(id: number, payload: Json) {
  try {
    await process(payload)
    await db.from('webhook_events').update({ processed_at: new Date().toISOString(), error: null }).eq('id', id)
  } catch (e) {
    await db.from('webhook_events').update({ error: String(e instanceof Error ? e.message : e) }).eq('id', id)
  }
}

Deno.serve(async (req) => {
  const url = new URL(req.url)

  if (req.method === 'GET') {
    const ok = url.searchParams.get('hub.mode') === 'subscribe' &&
      url.searchParams.get('hub.verify_token') === Deno.env.get('WA_VERIFY_TOKEN')
    return ok ? new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 }) : new Response('forbidden', { status: 403 })
  }
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405 })

  const raw = await req.text()
  if (!(await validSignature(raw, req.headers.get('x-hub-signature-256')))) return new Response('bad signature', { status: 401 })

  let payload: Json
  try { payload = JSON.parse(raw) } catch { return new Response('bad json', { status: 400 }) }

  const stored = await db.from('webhook_events').insert({ payload }).select('id').single()
  // Not stored = not safe to ack: 500 makes Meta retry.
  if (stored.error) return new Response('store failed', { status: 500 })

  const work = processStored(stored.data.id, payload)
  // @ts-ignore EdgeRuntime exists on Supabase Edge Functions
  if (typeof EdgeRuntime !== 'undefined') EdgeRuntime.waitUntil(work)
  else await work
  return new Response('ok', { status: 200 })
})
