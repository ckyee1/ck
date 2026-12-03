# Phase 11: failure alerts by email

Migration `20261203000016_alerts.sql` (applied), function `alert-send` (new, `verify_jwt = false`, checks the caller itself). Test: `supabase/tests/alerts.sql` (passes, rolled back).

## What it watches
`pg_cron` job `alert-check` runs every 10 minutes and records problems in the `alerts` table. Open problems show as red banners at the top of Admin → System health, even with no email set.

| Alert | Raised when |
|---|---|
| WhatsApp events failing | any webhook event in the last 24 h has an error or stayed unprocessed over 2 min |
| Replies failing to send | any outbound message failed in the last hour |
| OCR not finishing | an open proof has had no OCR result for over 10 min |
| OCR failing | 3 or more proofs failed OCR in the last 24 h |
| M3 import failed | the latest import failed |
| M3 data is stale | no successful import for 26 h (only after at least one success) |
| Automatic purge not running | auto-purge is on, messages past retention exist, and no purge ran in 36 h |

Email rules: sent when a problem starts, again every 6 h while it lasts, and once when it clears. An alert counts as sent only after Resend accepted the mail; a failed send is retried at the next scan.

## One-time setup (you)
1. Create a Resend account and an API key. Verify a sending domain in Resend. The free `onboarding@resend.dev` sender only delivers to the Resend account owner's own address.
2. Supabase → Edge Functions → Secrets, add:
   - `RESEND_API_KEY`: the key
   - `ALERT_FROM`: for example `CRM Alerts <alerts@yourdomain.com>`
   - `ALERT_CRON_SECRET`: the value from `select decrypted_secret from vault.decrypted_secrets where name = 'alert_cron_secret';` (SQL editor)
3. Admin → System health → "Send alerts to": enter the address, Save, then **Send test email**.

## Limits
- Email only. No WhatsApp or SMS.
- A silent webhook (no events at all) is not detected, only failed events.
- If the database is down, nothing alerts. Add an external uptime ping on the web app and on the webhook URL.
- If the secrets are missing, alerts still appear on the Health page but no email goes out. The test button reports that.
