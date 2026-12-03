# Phase 5 — Customers and M3 invoices

Migration `20261203000006_customers_m3.sql` is applied to the Supabase project.

## Try it
1. Sign in as an admin and open Admin → M3 sync.
2. Upload `docs/sample-m3/customers.csv` and `docs/sample-m3/invoices.csv`. Click Check files, then Import.
3. Open Customers, pick an account, check invoices and the sync banner.
4. Open a conversation → Link to account. A contact whose phone matches a customer is suggested automatically.

## Rules
- CSV columns: customers `account,name,phone`; invoices `invoice_no,account,due_date,total`. Dates are `YYYY-MM-DD`.
- Import is admin-only. It adds or updates rows and never deletes.
- Invoices for an unknown account are skipped and counted.
- Any CSV error blocks the whole import and shows the row number.
- The stale banner shows after 6 h without a successful import. Change it with a `settings` row `m3_stale_hours` (number).
- Phone match: digits only, leading `0` becomes `60`.
- Changing a link keeps the old one in history.
