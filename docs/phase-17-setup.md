# Phase 17: finish the code review

No browser run was possible, so the pages that Phase 16 skipped were read in the code: Proof review, Proof queue, Search, Customers, Customer, Link account, Users, Templates, Audit and M3 import.

## Fixed
| Screen | Problem | Fix |
|---|---|---|
| Proof review | After Verify moved to the next proof, or after "Open the earlier proof", the page kept the old edits, customer and ticked invoices. The next slip's OCR values were not loaded if any field had been edited. | The page now restarts for each proof (keyed on the proof id). The reject dialog is unaffected. |
| Proof review | Typing in the customer box then deleting everything left the box blank while the old customer was still selected. Verify stayed possible. | An empty box shows the selected customer again. |
| Search | Two quick searches could finish out of order and show the older result. | Only the newest search is shown. |
| Customers, Link account, Inbox | A customer account containing `/`, `?` or `#` gave a broken link. | Account is URL-encoded in all three links. |

## Read and left as is
- Erase lookup (Retention) treats `%` and `_` as wildcards. Admin only, 8 rows at most.
- Search dates and the holiday list use the database's UTC day, so a day edge can be off by up to 8 hours in Malaysia.
- Customer page: the selected invoice can be outside the active filter chip. Cosmetic.
- Proof queue, Users, Templates, Audit, M3 import: no defects found.

## Not checked
- No screen was opened in a browser, so the Proof review fix is reasoned from the code, not seen running. Layout and mobile width are unchecked.
- `tsc -b` and `vite build` pass.

## Manual check for you (about 5 minutes)
1. Open a proof, change its amount, verify it. The next proof must show its own OCR values and customer, with no invoices ticked.
2. On a proof, type in the Customer box and delete it. The selected customer name must come back.
3. Search twice quickly with different words. The list must match the last one.
