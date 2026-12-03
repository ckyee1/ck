// Sends a signed text-message webhook twice to check idempotency.
//   WA_APP_SECRET=... node supabase/tests/replay-webhook.mjs https://<ref>.supabase.co/functions/v1/wa-webhook
// Then expect exactly ONE new message from +60100000000 in the inbox.
// Media messages need a real Meta media id, so test those with the Meta test number.
import { createHmac } from 'node:crypto'

const [url] = process.argv.slice(2)
const secret = process.env.WA_APP_SECRET
if (!url || !secret) { console.error('usage: WA_APP_SECRET=... node replay-webhook.mjs <function-url>'); process.exit(1) }

const id = 'wamid.TEST' + Date.now()
const payload = {
  object: 'whatsapp_business_account',
  entry: [{ changes: [{ field: 'messages', value: {
    contacts: [{ wa_id: '60100000000', profile: { name: 'Replay Test' } }],
    messages: [{ from: '60100000000', id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body: 'replay test ' + id } }],
  } }] }],
}
const raw = JSON.stringify(payload)
const sig = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex')

for (let i = 1; i <= 2; i++) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': sig }, body: raw })
  console.log(`send ${i}: ${r.status}`)
}
const bad = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-hub-signature-256': 'sha256=00' }, body: raw })
console.log(`bad signature: ${bad.status} (expect 401)`)
