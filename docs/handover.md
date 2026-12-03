# Handover and runbook

For whoever runs the CRM day to day.

## 1. Owners (fill in before go-live)
| Role | Name | Contact |
|---|---|---|
| Support owner (first call for any problem) | | |
| Admin (users, templates, M3 import) | | |
| Finance lead (proof process owner) | | |
| Builder / developer | | |

## 2. What it is
| Part | Where | Notes |
|---|---|---|
| Web app (React, Vite) | Netlify, built from `web/` (`netlify.toml`) | Env vars `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. The anon key is public by design; data is protected by row level security |
| Database, auth, storage | Supabase project `eqccequskuqchwiufkgq`, region ap-northeast-1 (Tokyo) | Migrations in `supabase/migrations/` (01–13). Private bucket `wa-media` for files |
| WhatsApp in | Edge function `wa-webhook` | Checks Meta's signature, stores the raw payload first, then processes. Public URL, no JWT |
| WhatsApp out | Edge function `wa-send` | Enforces the 24 h window and approved templates server side. Retries failed sends |
| OCR | Edge function `ocr-proof` | Reads slips with a vision model. Agents always confirm |
| Admin tools | `admin-invite-user`, `retention-purge`, `wa-sync-templates` | Admin only, checked server side |
| M3 | CSV import in Admin → M3 sync | Adds and updates only. Never deletes. No live M3 link yet |

Design intent in `docs/crm-overview-plan.md`, flows in `docs/flow-*.md`, phase notes in `docs/phase-N-setup.md`.

## 3. Secrets (Supabase → Edge Functions → Secrets)
| Name | Used by | Needed for |
|---|---|---|
| `WA_VERIFY_TOKEN` | wa-webhook | Meta webhook handshake |
| `WA_APP_SECRET` | wa-webhook | Signature check. Without it every webhook is rejected |
| `WA_ACCESS_TOKEN` | wa-webhook, wa-send, wa-sync-templates | Talking to Meta. Use a permanent system-user token |
| `WA_PHONE_NUMBER_ID` | wa-send | Which number sends |
| `WA_BUSINESS_ACCOUNT_ID` | wa-sync-templates | Template sync |
| `ANTHROPIC_API_KEY` | ocr-proof | OCR. Optional `OCR_MODEL` |
| `WA_SEND_MODE` | wa-send | **Dev only.** `stub` pretends to send. Must not exist in production |

Never put these in the repo, in Netlify, or in chat. Rotating one: change it in Supabase, send a test message.

## 4. Routine tasks
| When | Task | How |
|---|---|---|
| Daily (until M3 is live-linked) | Import M3 customers and invoices | Admin → M3 sync, two CSV files. Check "Recent imports" shows ok. The stale banner appears after 6 h |
| Weekly | Look at Health | Admin → Health. Anything not green gets a ticket |
| As needed | Add or remove staff | Admin → Users and roles. Deactivate leavers the same day. History stays |
| As needed | Template changes | Create and approve in Meta, then Admin → Templates → Sync from Meta |
| Monthly | Check storage and backup | Health shows storage used. Supabase dashboard → Database → Backups shows the last good backup |
| After retention is set | Purge | Admin → Retention: read the preview, type PURGE. Irreversible |
| Quarterly | Review users and roles | Everyone listed still works here, admins are few |

## 5. When something goes wrong
Problems are scanned every 10 minutes and shown as red banners on Admin → System health. With the Resend setup in `phase-11-setup.md` they are also emailed to the support owner.

| Symptom | Likely cause | Do this |
|---|---|---|
| Customer messages stop arriving | Webhook subscription lost, token or app secret changed | Meta app → Webhooks: callback URL and `messages` subscribed. Check `WA_APP_SECRET`. Supabase → Logs → `wa-webhook`. Failed events are kept: `select id, error from webhook_events where error is not null;` |
| Replies show failed | Token expired, number id wrong, window closed | Read the error under the message. Fix the secret, press Retry. Window closed means use a template |
| Replies show sent but customers get nothing | `WA_SEND_MODE=stub` is set | Delete that secret |
| Proofs show "Reading slip…" and never fill | `ANTHROPIC_API_KEY` missing or out of credit, or file too large | Health → OCR. Agents can type values meanwhile. Fix the key, then "Re-run OCR" per proof |
| Invoices look wrong or old | M3 import stale or failed | Admin → M3 sync. Re-import. Failed imports change nothing |
| A user cannot sign in | Not activated, or deactivated | Admin → Users. New self sign-ups stay inactive until activated |
| Invite email never arrives | SMTP not set | Supabase → Authentication → SMTP |
| "being reviewed by …" on a proof | Another agent has it open | Locks expire after 30 min. A finance lead or admin can take over now |
| Page loads but all data is empty | Signed in but inactive, or wrong Supabase env vars on Netlify | Check the user is active. Check `VITE_*` values |

Re-running a failed webhook event: fix the cause, then replay that stored payload through `wa-webhook` (see `supabase/tests/replay-webhook.mjs` for how a signed request is built). Duplicates are ignored, so replaying is safe.

## 6. Data rules
- Messages, files and audit entries cannot be edited or deleted from the app. Only the purge does, and it is logged.
- Audit log is append-only in the database, even for the table owner.
- A verified or rejected proof is read-only. To correct it, a finance lead or admin reopens it (the removed allocations are kept in the audit log), then handles it again.
- Deleting one customer's data on request (PDPA): Admin → Retention → Erase one contact. Refused if the contact has verified payment proofs; that case is a reviewed SQL job.

## 7. Known limits and open items
- **Search** covers customer, phone, message text, file name and date (Phase 9). It takes about 40 ms at 30k messages and grows with history; re-measure past ~200k messages.
- **Templates with variables** are supported in the Inbox picker; the reject dialog lists only templates without values.
- **Scheduled purge** exists but is off by default and needs the `PURGE_CRON_SECRET` setup in `phase-10-setup.md`. A failed scheduled run is not reported anywhere yet.
- **Failure alerts** need the Resend setup; the silent-webhook alert (`phase-12-setup.md`) is off until you turn it on after go-live; a database outage is not detected. **No live M3 connection**, **no uptime ping**, Sentry only if you set `VITE_SENTRY_DSN`, and backup age is not measured (you record each restore test on Admin → System health; it alerts after 90 days). See `phase-14-setup.md`.
- **Restore drill** and **PDPA review** are not done.
- **Region** is Tokyo; the original assumption was Singapore.
- A handled proof can be reopened by a finance lead or admin (reason required, audited).
- Every inbound image or PDF becomes a proof, including non-slips; reject them with reason "Not a payment proof".

## 8. Test and tooling
| File | Purpose |
|---|---|
| `supabase/tests/rls.sql`, `proofs.sql`, `admin.sql` | Access control, proof rules, admin rules. Run in a rolled-back transaction |
| `supabase/tests/perf-read.sql` | Read speed with 30k messages |
| `supabase/tests/load-webhook.mjs`, `load-cleanup.sql` | Webhook load test and its cleanup (staging only) |
| `supabase/tests/replay-webhook.mjs` | Signature and duplicate check |
| `web/tests/csv.test.ts` | CSV reader (`node --test tests/csv.test.ts` from `web/`) |

On Windows, the folder name contains `&`, so `npm run` fails there. Run tools directly: `node node_modules/typescript/bin/tsc -b` and `node node_modules/vite/bin/vite.js build` from `web/`, or move the project to a path without `&`.
