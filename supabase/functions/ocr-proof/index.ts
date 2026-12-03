// Read amount, date and reference off a payment slip with a vision model. Staff always confirm the values.
//   POST { proof_id }  — caller: signed-in active staff, or the service role (wa-webhook)
// Secrets: ANTHROPIC_API_KEY (without it the proof gets ocr.error = "OCR not configured" and stays manual),
// optional OCR_MODEL (default claude-haiku-5-5).
// Never overwrites values an agent already saved: amount/date/reference are only filled while still empty.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const url = Deno.env.get('SUPABASE_URL')!
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const db = createClient(url, serviceKey)
const MODEL = Deno.env.get('OCR_MODEL') ?? 'claude-haiku-5-5'
const MAX_BYTES = 10 * 1024 * 1024
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']

const cors = {
  'Access-Control-Allow-Origin': '*', // auth is the JWT, not the origin
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

// deno-lint-ignore no-explicit-any
type Json = any

const PROMPT = `This is a bank transfer slip or payment receipt. Read it and answer with ONE JSON object and nothing else:
{"amount": number or null, "date": "YYYY-MM-DD" or null, "reference": string or null, "confidence": "high"|"medium"|"low"}
amount = the amount paid, as a plain number without currency or thousands separators. reference = the payment reference or transaction reference printed on the slip.
Use null for anything you cannot read. If this is not a payment slip, return all null and confidence "low".`

function b64(bytes: Uint8Array) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

async function readSlip(bytes: Uint8Array, mime: string): Promise<Json> {
  const key = Deno.env.get('ANTHROPIC_API_KEY')
  if (!key) return { error: 'OCR not configured' }
  const block = mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: mime, data: b64(bytes) } }
    : { type: 'image', source: { type: 'base64', media_type: mime, data: b64(bytes) } }
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: MODEL, max_tokens: 300, messages: [{ role: 'user', content: [block, { type: 'text', text: PROMPT }] }] }),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) return { error: j.error?.message ?? `OCR HTTP ${res.status}` }
  const text: string = j.content?.find((c: Json) => c.type === 'text')?.text ?? ''
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return { error: 'OCR returned no JSON' }
  try { return JSON.parse(m[0]) } catch { return { error: 'OCR returned invalid JSON' } }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'method not allowed' })

  const auth = req.headers.get('authorization') ?? ''
  if (auth !== `Bearer ${serviceKey}`) {
    const { data: u } = await createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } }).auth.getUser()
    if (!u.user) return reply(401, { error: 'not signed in' })
    const prof = await db.from('profiles').select('active').eq('user_id', u.user.id).maybeSingle()
    if (!prof.data?.active) return reply(403, { error: 'account not active' })
  }

  const { proof_id } = await req.json().catch(() => ({}))
  const proof = await db.from('proofs').select('id,status,amount,paid_date,reference,media(storage_path,mime,size_bytes)').eq('id', proof_id ?? '').maybeSingle()
  if (!proof.data) return reply(404, { error: 'proof not found' })
  if (proof.data.status === 'verified' || proof.data.status === 'rejected') return reply(409, { error: 'proof already handled' })
  // deno-lint-ignore no-explicit-any
  const media = (proof.data as any).media as { storage_path: string; mime: string; size_bytes: number }

  let ocr: Json
  if (media.size_bytes > MAX_BYTES) ocr = { error: 'file too large for OCR' }
  else if (media.mime !== 'application/pdf' && !IMAGE_TYPES.includes(media.mime)) ocr = { error: `unsupported type ${media.mime}` }
  else {
    const file = await db.storage.from('wa-media').download(media.storage_path)
    ocr = file.error ? { error: `download: ${file.error.message}` } : await readSlip(new Uint8Array(await file.data.arrayBuffer()), media.mime)
  }

  const amount = typeof ocr.amount === 'number' && ocr.amount > 0 ? ocr.amount : null
  const date = typeof ocr.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(ocr.date) ? ocr.date : null
  const reference = typeof ocr.reference === 'string' && ocr.reference.trim() ? ocr.reference.trim() : null
  const patch: Record<string, unknown> = { ocr: { ...ocr, at: new Date().toISOString() } }
  if (proof.data.amount == null && amount != null) patch.amount = amount
  if (proof.data.paid_date == null && date) patch.paid_date = date
  if (proof.data.reference == null && reference) patch.reference = reference
  const up = await db.from('proofs').update(patch).eq('id', proof.data.id).in('status', ['new', 'in_review'])
  if (up.error) return reply(500, { error: up.error.message })
  return reply(200, { ok: !ocr.error, ocr })
})
