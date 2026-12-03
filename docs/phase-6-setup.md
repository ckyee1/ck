# Phase 6 — Payment proof matching

Migrations 07–10 and the functions `ocr-proof` and `wa-webhook` (v2) are deployed to the Supabase project.

## Secrets
Without the key, OCR is skipped and proofs are typed in by hand.
```powershell
supabase secrets set ANTHROPIC_API_KEY=sk-ant-... --project-ref eqccequskuqchwiufkgq
```
Optional `OCR_MODEL` (default `claude-haiku-5-5`). Slips are sent to the Anthropic API for reading. Check this against the PDPA position before production.

## How it works
- Every inbound image or PDF becomes a proof (DB trigger on `media`). Other files do not. A non-slip image is rejected with reason "Not a payment proof" and no message.
- `wa-webhook` calls `ocr-proof` after storing the file. OCR failure never loses the message. Agents can edit values or press Re-run OCR.
- Opening a proof claims it. Another agent cannot change it until the claim is 30 minutes old. Leads and admins can always take over. Back to queue releases it.
- Verify is one DB transaction (`verify_proof`): allocations, difference, status, audit. It refuses allocations above an invoice's unpaid amount or above the proof amount. A leftover needs a treatment (credit, apply later, refund).
- Invoice status follows from verified allocations: fully covered = Verified, partly covered = Matched.
- Reject (`reject_proof`) needs a reason. The template is sent first through `wa-send`. If the send is refused, nothing is rejected. A template that Meta later fails shows in the thread with Retry.
- Duplicate flag: same file hash, or same amount + reference + date, as an earlier proof.
- Unknown sender flag: no active account link. Use "Link sender to account", or pick a customer for this proof only.
- "Amount differs" flag: linked customer has no open invoice equal to the amount.

## Not covered yet
- `WA_SEND_MODE=stub` still has to be set for template sends to succeed without Meta.
- Proof review shows one proof at a time. There is no "next proof" button.
- A proof verified against another customer than the linked one is allowed. The picker shows who it is.

## Tests
`supabase/tests/proofs.sql` (run in a rolled-back transaction, like `rls.sql`).
