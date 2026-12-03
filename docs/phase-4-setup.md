# Phase 4 setup: reply and assignment

## 1. Database
SQL editor: `supabase/migrations/20261203000004_reply_assign.sql`.
Re-run `supabase/seed-demo.sql` to add the sample templates (dev only).
Make sure a queue exists (`supabase/seed.sql` adds "Finance queue"); new conversations land in it.

## 2. Deploy the send function
```
supabase functions deploy wa-send
```
It keeps JWT verification on (only signed-in users can call it).

## 3. Secrets
Without Meta (dev): `supabase secrets set WA_SEND_MODE=stub` marks messages "sent" without calling WhatsApp.
Never set this in production.

With Meta (later): `supabase secrets set WA_ACCESS_TOKEN=... WA_PHONE_NUMBER_ID=...` and remove `WA_SEND_MODE`.
With neither, a send is stored as **Failed: WhatsApp not configured** (visible, retryable), never dropped.

## 4. Rules (assumed, confirm)
- Free text only inside 24 h of the customer's last message; otherwise approved template only. Enforced in `wa-send`.
- Any staff can claim an unassigned conversation. Only lead/admin can take over or assign. An agent cannot reply in someone else's conversation.
- No auto-assignment; new conversations go to the queue and staff claim them.

## 5. Check
- Claim a demo conversation, reply, see Sent. Open the window-closed demo (Kedai Seng): text box is disabled, "Send template" works.
- Sign in as a second agent: cannot claim or reply in the first agent's conversation; a lead/admin can take over and use "Assign to".
- Without `WA_SEND_MODE`, sending shows Failed, and Retry works once configured.
