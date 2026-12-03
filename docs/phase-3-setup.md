# Phase 3 setup: WhatsApp webhook

Project ref: `eqccequskuqchwiufkgq`. No secrets in this file.

## 1. Run the migration
SQL editor: `supabase/migrations/20261203000003_archive.sql`.

## 2. Meta side (test number first)
1. Meta developer app, WhatsApp product, add the test number.
2. Note: **App Secret** (App settings, Basic), **permanent access token** (System User token with `whatsapp_business_messaging`).
3. Pick any random string as **verify token**.

## 3. Deploy the function
```
supabase login
supabase link --project-ref eqccequskuqchwiufkgq
supabase secrets set WA_VERIFY_TOKEN=<random> WA_APP_SECRET=<app secret> WA_ACCESS_TOKEN=<token>
supabase functions deploy wa-webhook --no-verify-jwt
```
`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected automatically.

## 4. Point Meta at it
WhatsApp, Configuration, Webhook:
- Callback URL: `https://eqccequskuqchwiufkgq.supabase.co/functions/v1/wa-webhook`
- Verify token: the one from step 3
- Subscribe to the `messages` field.

## 5. Check
- Send a text and a photo from a phone to the test number. Both show in Inbox within seconds; the photo opens.
- Idempotency: `WA_APP_SECRET=<secret> node supabase/tests/replay-webhook.mjs <function url>` → two 200s, one new message, bad signature gives 401.
- Dead letter: `select id, received_at, error from webhook_events where error is not null or processed_at is null;` should be empty.

## Known limits
- Search matches customer name, phone and date only (no message text).
- A failed event keeps its raw payload in `webhook_events` but there is no retry button yet (admin tooling in Phase 7).
- The function was not run locally (no Deno here); first real test is step 5.
