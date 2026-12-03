# Phase 7 — Admin, compliance, hardening

Migration 11 and the functions `admin-invite-user`, `retention-purge`, `wa-sync-templates` are deployed.

## What is built
| Screen | What it does |
|---|---|
| Admin → Users and roles | Invite by email, change role, activate or deactivate, queue membership, add queues. You cannot change your own role or status, and the last active admin cannot be demoted (DB trigger). |
| Admin → Templates | List with approval state. "Sync from Meta" pulls names, text and state. Hand-add and hand-set state while Meta is not connected. Agents only ever see approved templates (RLS). |
| Admin → Retention | Set N years, see what is due (messages, files, size), purge log. Purge needs N set, the word PURGE typed, and runs only when started. Proofs still new or in review are never purged. |
| Admin → Audit log | Filter by user, area, date range. Latest 300 entries. Read-only, append-only in the DB. |
| Admin → Health | Live checks for WhatsApp events, M3 import, OCR, storage. Backup is a pointer to the Supabase dashboard. Number migration checklist is editable here. |

## Setup you must do
1. **Invite emails:** Supabase → Authentication → SMTP (the built-in sender is rate limited), and Authentication → URL Configuration → Site URL = the Netlify URL.
2. **Leaked password protection:** Supabase → Authentication → Providers → Email → enable it (the security advisor flags it as off).
3. **Template sync:** `supabase secrets set WA_BUSINESS_ACCOUNT_ID=<WABA id>` next to the existing `WA_ACCESS_TOKEN`.
4. **Retention period:** the business has to decide N (Admin → Retention). Nothing is purged until then.

## Decisions and deviations from the plan
- **No scheduled purge yet.** The plan had a `pg_cron` job. An unattended irreversible delete before UAT was judged riskier than a button an admin presses on purpose. To schedule later, call `retention-purge` from `pg_cron` + `pg_net` with a service key stored in Vault, and add a "dry run" first.
- **Purge scope:** messages, their files in Storage, the proofs attached to them (and allocations), and raw webhook payloads older than the cutoff. Contacts, conversations, customers, invoices and the audit log are kept. Files are deleted before rows, so a failed run can be repeated.
- **Backup status is not measured.** Supabase does not expose it to SQL. The Health card says so on purpose rather than showing a fake "OK".
- **WhatsApp "down" cannot be detected from silence.** The card warns when events fail processing, and shows the last event time.
- Templates with `{{variables}}` are stored but `wa-send` cannot fill variables yet.

## Not done in this phase (needs you or a later step)
- **Restore drill:** restore a Supabase backup into a scratch project and check that proofs, invoices and a media file open. Needs a paid plan with backups/PITR enabled. Not done.
- **Uptime ping and error tracking** (Sentry on the SPA, an uptime check on the webhook URL). Not set up.
- **Storage capacity bar:** only size used is shown; capacity depends on the plan.
- **PDPA review:** private bucket and 60 s signed URLs are in place; slips are also sent to the Anthropic API for OCR (Phase 6). A data-subject deletion procedure is not written: today it means deleting a contact's messages by hand in SQL, which would need an admin tool.

## Tests
`supabase/tests/admin.sql`: agent locked out of admin and purge functions, self-lockout guard, retention bounds, preview counts, purge removes the right rows and keeps held-back and recent ones, purge is logged and audited. Run in a rolled-back transaction like the others.
