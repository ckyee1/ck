# Phase 9: known gaps closed

Migration `20261203000014_phase9_gaps.sql` (applied), functions `wa-send` (v2) and `subject-erase` (new) deployed. Test: `supabase/tests/phase9.sql` (passes, rolled back).

| Gap | What changed | Where |
|---|---|---|
| Search by message text | `search_messages` also matches message text and file names. Trigram index on `messages.body` | Search page, label "Customer, phone or message text" |
| "Next proof" | After Verify or Reject the app opens the oldest open proof nobody else is reviewing, else the queue | ProofReview, RejectDialog |
| Undo a handled proof | `reopen_proof(id, reason)`: finance lead or admin. Removes allocations and difference, proof returns to `new`, invoices unpaid again. A snapshot of what was removed goes to the audit log (action `REOPEN`) | "Reopen proof" button on a handled proof |
| Templates with values | Body placeholders `{{1}}`, `{{2}}` get input boxes in the Inbox picker. `wa-send` takes `params`, sends them to Meta as body parameters, stores the filled text. Retry keeps the values | Inbox, `wa-send` |
| Erase one contact | Admin → Retention → "Erase one contact". Removes messages, files, proofs, raw webhook records and the contact. Audit action `ERASE` (last 4 digits only). Admin must type the full phone number | `subject-erase`, `subject_preview`, `subject_erase` |

## Rules and limits
- **Erase is refused** when the contact has verified payment proofs. Those are financial records. A person decides, then does it by SQL and logs it.
- **Reject dialog** lists only templates without values. Use the Inbox picker for templates that need values.
- **Reopen** needs a lead or admin. The old reviewer's decision is kept only in the audit log.
- Text search is `ilike` plus a trigram index. Fine at tens of thousands of messages. Re-measure with `supabase/tests/perf-read.sql` as history grows.

## Not done (decision needed)
- **Scheduled purge.** Left manual on purpose: an automatic job deleting customer records should be your choice. If you want it, say the run time and who is told when it runs, and it can be added with pg_cron.
- Uptime ping, Sentry, backup-age check, restore drill, live M3 link: unchanged.
