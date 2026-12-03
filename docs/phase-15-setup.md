# Phase 15: SQL test re-run

All test files in `supabase/tests/` were re-run against the live project after migrations 12 to 19. Nothing failed, so no code or migration changed.

| File | Covers | Result |
|---|---|---|
| `rls.sql` | Row access by role, audit log immutability, assignment, M3 import and links | Passed |
| `admin.sql` | Admin guards, retention preview, purge functions | Passed |
| `proofs.sql` | Proof detection, claim lock, verify, reject, duplicates | Passed |
| `phase9.sql` | Text search, reopen proof, contact erasure | Passed |
| `purge-schedule.sql` | Scheduled purge settings and guards | Passed |
| `alerts.sql` | Alerts, silent webhook, holidays, window, purge call outcome, restore test (whole file in one run) | Passed |

`load-cleanup.sql` and `perf-read.sql` are load-test tools, not tests, and were not run.

## How it was run
Each file's SQL was sent through the Supabase SQL tool as one transaction that rolls back, so no data was kept. This is the same statements as `psql -v ON_ERROR_STOP=1 -f <file>`, with a final `select '<NAME> PASSED'` added to see the result. To repeat from your own machine, use the `psql` line at the top of each file.

## Limits
- `admin.sql` assumes no real messages older than 2 years and `retention_years` not set. Re-run it only before you set a retention period, or after clearing that setting in a scratch project.
- These tests cover the database. Edge functions and the browser screens are not covered.
- Run against the live project (rolled back). A scratch project is safer once real data exists.
