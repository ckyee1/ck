# Phase 16: UI review

## What was done
A browser click-through was planned but not possible: the Browser pane never kept a sign-in session, so no screen was opened with data. A code review of the newest screens was done instead. Pages read: Admin → System health, Admin → Retention, the reject dialog, and the template value inputs in the Inbox.

## Fixed
| Screen | Problem | Fix |
|---|---|---|
| System health → Backup | Pressing Cancel on the note prompt still recorded a restore test | Cancel now records nothing |
| Retention → Erase one contact | Searching for a number with no contact showed nothing | Shows "No contact matches that number." |

Reviewed and fine: template value inputs reset when the template changes; the reject dialog lists only templates without values; the holiday list uses the UTC date (off by one only between 00:00 and 08:00 Malaysia time, harmless).

## Not checked
- No screen was opened in a browser: layout, mobile width and runtime errors are unchecked.
- Not read in this phase: Proof review, Search, Customer, Link account, Users, Templates, Audit, M3 pages.
- `tsc -b` and `vite build` pass.

## Manual check for you (about 10 minutes)
1. Sign in as admin and open Admin → System health. Press **Record restore test**, then Cancel. The card must still say "No restore test recorded".
2. Open Admin → Retention, type a number that has no contact (at least 4 digits), press Find. A red message must appear.
3. Open each admin page and the Inbox, Proofs and Search pages once and watch for blank screens or errors.
4. Narrow the browser window to phone width on Inbox and System health.
