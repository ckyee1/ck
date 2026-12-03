# Cut-over runbook — move the production number

**Read this first.** After the number moves to the WhatsApp Cloud API, the **WhatsApp Business app on that number stops working**. Staff can no longer read or answer customers on their phones with it. Conversation history in the old app does not move to the CRM. Tell staff before, not after.

Not started. Nothing in this file has been done; it is the plan to follow.

## 1. Preconditions (all must be true, no exceptions)
| # | Condition | Who | Done |
|---|---|---|---|
| 1 | UAT signed off (`uat-plan.md` §5) | Finance lead | |
| 2 | Meta business verification **approved** | Business owner | |
| 3 | Provider chosen (plan assumes Meta Cloud API direct) | Business owner | |
| 4 | Production templates approved by Meta (at least "proof rejected") | Admin | |
| 5 | Retention period N decided and set | Business owner | |
| 6 | Backups enabled on the Supabase project and **one restore tested into a scratch project**, then press "Record restore test" on Admin → System health | Admin | |
| 7 | Supabase Auth: SMTP, Site URL = production URL, leaked-password protection on | Admin | |
| 8 | Region decision made. The project runs in **ap-northeast-1 (Tokyo)**. If the business needs Singapore for PDPA or latency, create a new project and migrate **before** go-live, not after | Business owner | |
| 9 | Slips go to the Anthropic API for OCR: accepted by whoever owns PDPA | Business owner | |
| 10 | Support owner named in `handover.md` §1 | Business owner | |
| 11 | Staff told the date and the "app stops working" warning (template in §6) | Finance lead | |

## 2. Secrets for production
Set in Supabase (Project settings → Edge Functions → Secrets, or `supabase secrets set`):

`WA_VERIFY_TOKEN`, `WA_APP_SECRET`, `WA_ACCESS_TOKEN` (permanent system-user token, not the 24 h test token), `WA_PHONE_NUMBER_ID`, `WA_BUSINESS_ACCOUNT_ID`, `ANTHROPIC_API_KEY`.

> **`WA_SEND_MODE` must NOT exist in production.** In stub mode the CRM marks replies "sent" without sending anything. Customers would get nothing while staff believe they were answered. Delete the secret and send one real reply to a staff phone before opening to customers.

## 3. Timeline
**T-7 days**
- Preconditions 1–10 done. Rehearse this runbook on the staging number end to end, including rollback (§5).
- Import real M3 data. Invite real users. Check Health is green.

**T-1 day**
- Announce the freeze window to staff. Confirm who is on call (§7).
- Export anything staff still need from the old WhatsApp Business app (important chats, media). It will not be readable on the number after cut-over.
- Take a manual database backup (Supabase dashboard → Database → Backups).

**T-0 (pick a quiet hour, not month end)**
1. Freeze window starts. Staff stop using the Business app on that number.
2. In Meta Business Manager, add the production number to the WhatsApp Business Account and complete verification (the number leaves the Business app here). Keep the SMS or call verification phone to hand.
3. Set `WA_PHONE_NUMBER_ID` to the production number's id (new value, same secret name). Redeploy is not needed for secrets.
4. In the Meta app: Webhooks → set callback URL `https://eqccequskuqchwiufkgq.supabase.co/functions/v1/wa-webhook` and the verify token → subscribe to `messages`.
5. Send a message from a staff phone to the number. Check it appears in the Inbox.
6. Reply from the CRM. Check the staff phone receives it (confirms `WA_SEND_MODE` is gone).
7. Send a test slip (staff phone, photo). Check the proof queue and OCR.
8. Run `node supabase/tests/replay-webhook.mjs <webhook url>` once with the production `WA_APP_SECRET` **only if** the +60100000000 test contact is acceptable in production; otherwise skip it. If it was run, delete that contact afterwards.
9. Freeze ends. Announce: the number is live in the CRM.
10. Admin → System health: turn on the silent-webhook alert (`phase-12-setup.md`) and send the test email (`phase-11-setup.md`).

## 4. First 48 hours
Check every few hours on day 1, then morning and evening on day 2:
- Admin → Health: WhatsApp events not failing, last event recent during working hours, OCR not failing, M3 import fresh.
- Supabase → Logs → Edge Functions: errors from `wa-webhook`, `wa-send`, `ocr-proof`.
- SQL, expect `0` and `0`:
  ```sql
  select count(*) from webhook_events where error is not null;
  select count(*) from messages where direction = 'out' and status = 'failed';
  ```
- Ask staff: any customer messages they cannot find? Compare the count of messages Meta shows (Business Manager → Insights) with the Inbox if there is doubt.
- Do not purge, do not change roles in bulk, do not import a new schema during this window.

## 5. Rollback plan
Decide the trigger **before** starting. Roll back if any of these happens and is not fixed within 60 minutes:
- Customer messages are not arriving in the CRM (events failing, or none arriving during working hours).
- Replies are not reaching customers.
- Data loss or wrong data is suspected.

What rolling back means, honestly:
1. **The number cannot simply go back to the Business app.** Once it is on the Cloud API, returning it means deregistering it from the Cloud API in Meta and re-registering it in the Business app by SMS verification. Expect about an hour, and the Business app's old chat history may not return. Treat this as the last resort.
2. **Cheaper fixes first:** a bad token (replace `WA_ACCESS_TOKEN`), a wrong phone number id (fix `WA_PHONE_NUMBER_ID`), a bad webhook subscription (re-subscribe `messages`). Most failures are these.
3. **Webhook problems do not lose messages.** Meta retries for days. Raw payloads are stored before processing; failed ones keep an `error` and can be re-run after the fix.
4. **Database problems:** restore from the T-1 backup into a scratch project first, compare, then decide. Never restore over production without a second person agreeing.
5. **Fall back to phones for the day:** if the CRM is down but the number works, staff can reach customers from the Meta Business Suite inbox (web) on that number as a stopgap.

## 6. Message to staff (edit, then send the day before)
> On **[date], [time]** we move our WhatsApp number to the new CRM. From then on you can no longer read or answer customers on the WhatsApp Business app on your phone for this number. Use the CRM in your browser instead: **[URL]**. Your login: **[how they get it]**. Old chats stay in the old app until the move and are not copied. Save anything you still need before **[time]**. Problems during the first two days: **[support owner, contact]**.

## 7. Contacts for the day
| Role | Name | Phone |
|---|---|---|
| Support owner (decides rollback) | | |
| Admin | | |
| Finance lead | | |
| Meta Business Manager admin (has the verification phone) | | |
| Builder / developer | | |

## 8. Sign-off after 48 hours
- [ ] No Blocker or Major open from the first 48 hours
- [ ] Backup ran on the production project after go-live
- [ ] Support owner confirms they can run the routine tasks in `handover.md`
