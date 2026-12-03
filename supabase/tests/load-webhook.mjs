// Load test for the WhatsApp webhook: signed text messages from many fake customers, with Meta-style retries.
//   WA_APP_SECRET=... node supabase/tests/load-webhook.mjs <webhook-url> [messages=500] [concurrency=10] [contacts=40]
// Defaults mimic one busy day (~500 messages) arriving in a burst, far faster than real traffic.
// Test customers use phones +60199990000 ... so supabase/tests/load-cleanup.sql can remove them afterwards.
// Text only: media needs real Meta media ids. About 5% of messages are re-sent with the same id to check idempotency.
// Run against staging, not production. It writes real rows.
import { createHmac } from 'node:crypto'

const [url, nMsgs = '500', conc = '10', nContacts = '40'] = process.argv.slice(2)
const secret = process.env.WA_APP_SECRET
if (!url || !secret) { console.error('usage: WA_APP_SECRET=... node load-webhook.mjs <webhook-url> [messages] [concurrency] [contacts]'); process.exit(1) }
const total = Number(nMsgs), workers = Number(conc), contacts = Number(nContacts)
const run = Date.now()

const payload = (i) => {
  const wa = String(60199990000 + (i % contacts))
  return {
    id: `wamid.LOAD${run}.${i}`,
    body: JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ field: 'messages', value: {
        contacts: [{ wa_id: wa, profile: { name: `Load Test ${i % contacts}` } }],
        messages: [{ from: wa, id: `wamid.LOAD${run}.${i}`, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: `load test ${run} #${i}` } }],
      } }] }],
    }),
  }
}
const send = async (body) => {
  const sig = 'sha256=' + createHmac('sha256', secret).update(body).digest('hex')
  const t = performance.now()
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig }, body })
    return { status: r.status, ms: performance.now() - t }
  } catch { return { status: 0, ms: performance.now() - t } }
}

const jobs = []
for (let i = 0; i < total; i++) {
  const p = payload(i)
  jobs.push(p.body)
  if (i % 20 === 0) jobs.push(p.body) // 5% retries of the same message id
}
const results = []
let next = 0
const started = performance.now()
await Promise.all(Array.from({ length: workers }, async () => {
  while (next < jobs.length) results.push(await send(jobs[next++]))
}))
const secs = (performance.now() - started) / 1000

const by = {}
for (const r of results) by[r.status] = (by[r.status] ?? 0) + 1
const ms = results.map((r) => r.ms).sort((a, b) => a - b)
const q = (p) => ms[Math.min(ms.length - 1, Math.floor(ms.length * p))].toFixed(0)
console.log(`sent ${results.length} requests (${total} unique messages + ${jobs.length - total} retries) in ${secs.toFixed(1)} s`)
console.log('status counts:', by)
console.log(`latency ms: p50 ${q(0.5)}  p95 ${q(0.95)}  max ${ms.at(-1).toFixed(0)}`)
console.log('\nNow check in SQL (expect exactly the unique count, no duplicates, no failed events):')
console.log(`  select count(*) from messages where body like 'load test ${run} #%';   -- expect ${total}`)
console.log(`  select count(*) from webhook_events where received_at > now() - interval '1 hour' and error is not null;   -- expect 0`)
console.log(`  select count(*) from webhook_events where received_at > now() - interval '1 hour' and processed_at is null;   -- expect 0 once the queue drains`)
if ((by[200] ?? 0) !== results.length) process.exitCode = 1
