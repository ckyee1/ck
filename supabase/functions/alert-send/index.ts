// Email failure alerts through Resend. Two callers:
//   - pg_cron (run_alert_check) with header x-cron-secret = ALERT_CRON_SECRET and body
//     { to, send: [{kind, detail}], recovered: [{kind, detail}] }
//   - a signed-in admin with { test: true }, which sends a test mail to the saved alert address
// Secrets: RESEND_API_KEY, ALERT_FROM (a sender on a domain verified in Resend), ALERT_CRON_SECRET.
// Alerts are marked notified only after Resend accepted the mail, so a failed send is retried on the next scan.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const url = Deno.env.get('SUPABASE_URL')!
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const cors = {
  'Access-Control-Allow-Origin': '*', // auth is the secret or the JWT, not the origin
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

const LABEL: Record<string, string> = {
  webhook_failing: 'WhatsApp events failing',
  webhook_silent: 'No WhatsApp messages arriving',
  send_failing: 'Replies failing to send',
  ocr_stuck: 'OCR not finishing',
  ocr_failing: 'OCR failing',
  m3_failed: 'M3 import failed',
  m3_stale: 'M3 data is stale',
  purge_stalled: 'Automatic purge not running',
  purge_call_failed: 'Scheduled purge call failed',
  restore_drill_overdue: 'Restore test overdue',
}
type Item = { kind: string; detail: string }
const line = (i: Item) => `- ${LABEL[i.kind] ?? i.kind}: ${i.detail}`

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'method not allowed' })

  const secret = Deno.env.get('ALERT_CRON_SECRET') ?? ''
  const given = req.headers.get('x-cron-secret') ?? ''
  const byCron = secret.length >= 32 && given.length === secret.length &&
    given.split('').reduce((d, ch, i) => d | (ch.charCodeAt(0) ^ secret.charCodeAt(i)), 0) === 0

  const body = await req.json().catch(() => ({}))
  let to = ''
  let send: Item[] = []
  let recovered: Item[] = []

  if (byCron) {
    to = String(body.to ?? '')
    send = Array.isArray(body.send) ? body.send : []
    recovered = Array.isArray(body.recovered) ? body.recovered : []
  } else {
    const auth = req.headers.get('authorization') ?? ''
    const { data: u } = await createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } }).auth.getUser()
    if (!u.user) return reply(401, { error: 'not signed in' })
    const me = await db.from('profiles').select('active,role').eq('user_id', u.user.id).maybeSingle()
    if (!me.data?.active || me.data.role !== 'admin') return reply(403, { error: 'admin only' })
    if (body.test !== true) return reply(400, { error: 'only { test: true } is allowed for a signed-in caller' })
    const s = await db.from('settings').select('value').eq('key', 'alert_email').maybeSingle()
    to = typeof s.data?.value === 'string' ? s.data.value : ''
    if (!to) return reply(409, { error: 'save an alert email address first' })
    send = [{ kind: 'test', detail: 'This is a test alert from the CRM. If you can read this, alert email works.' }]
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return reply(400, { error: 'no valid recipient' })
  if (send.length === 0 && recovered.length === 0) return reply(200, { ok: true, sent: false })

  const key = Deno.env.get('RESEND_API_KEY')
  const from = Deno.env.get('ALERT_FROM')
  if (!key || !from) return reply(503, { error: 'RESEND_API_KEY and ALERT_FROM are not set' })

  const parts: string[] = []
  if (send.length) parts.push('Problems:\n' + send.map(line).join('\n'))
  if (recovered.length) parts.push('Recovered:\n' + recovered.map(line).join('\n'))
  parts.push('Open Admin > System health in the CRM for details.')
  const subject = send.length
    ? `[CRM] ${send.length} problem${send.length === 1 ? '' : 's'}: ${send.map((i) => LABEL[i.kind] ?? i.kind).join(', ')}`.slice(0, 150)
    : '[CRM] Recovered'

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject, text: parts.join('\n\n') }),
  }).catch((e) => ({ ok: false, status: 0, text: async () => String(e) }) as unknown as Response)
  if (!res.ok) return reply(502, { error: `Resend refused the mail (HTTP ${res.status}): ${(await res.text()).slice(0, 200)}` })

  if (byCron && send.length) await db.rpc('alert_mark_notified', { p_kinds: send.map((i) => i.kind) })
  return reply(200, { ok: true, sent: true })
})
