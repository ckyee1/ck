# UAT plan — Phase 8

Goal: real finance staff run real days of work on a **staging number** and sign off, or give us a fix list.
Nothing here touches the production WhatsApp number.

## 1. Setup (before day 1)
| # | Item | Done |
|---|---|---|
| 1 | Meta developer app with a **test number** (or a spare real number) connected to the webhook URL `https://eqccequskuqchwiufkgq.supabase.co/functions/v1/wa-webhook` | |
| 2 | All function secrets set (see `handover.md` §3). `WA_SEND_MODE` must be **unset** so replies really send | |
| 3 | At least 2 approved templates, including a "proof rejected" one | |
| 4 | M3 sample or a real export imported (Admin → M3 sync) | |
| 5 | Netlify site live with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` | |
| 6 | One admin, 3–5 UAT users (mix of agent and finance lead) invited and active | |
| 7 | 5 testers' own phones added as "customers" in the M3 sample (so linking can be tried) | |
| 8 | Load test passed on staging (§4) | |

## 2. Scenarios
Run each as the role shown. Tick Pass / Fail, write the problem in the fix list. "Expected" is what must happen.

### Inbox and reply
| # | Steps | Expected | Pass |
|---|---|---|---|
| I1 | Customer phone sends a text | Appears in Inbox within a few seconds, unread, no refresh needed | |
| I2 | Open the conversation, claim it, reply with text | Customer receives it. Ticks go sent → delivered → read | |
| I3 | A second agent opens a conversation claimed by someone else | Cannot reply. Finance lead and admin can take over | |
| I4 | Wait over 24 h (or use an old conversation), try free text | Free text blocked. Template picker is offered and works | |
| I5 | Turn the phone off at Meta's side / use a bad number, send | Message shows failed with a reason. Retry works once fixed | |
| I6 | Customer sends a PDF and a photo | Both open in the viewer | |
| I7 | Search by phone, by customer name, by date range | Right conversations and messages found; opening a hit shows the thread | |

### Customers and invoices
| # | Steps | Expected | Pass |
|---|---|---|---|
| C1 | Admin imports customers and invoices CSV | Counts shown. A bad row blocks the import and names the row | |
| C2 | Open a conversation from an unlinked number → Link to account | Phone match suggested first. Two accounts on one number shows a warning | |
| C3 | Link, then change the link | Old link stays in history on the customer page | |
| C4 | Stop importing for over 6 h | Stale banner shows on the customer page and in the proof picker | |

### Payment proof
| # | Steps | Expected | Pass |
|---|---|---|---|
| P1 | Customer sends a clear bank slip | Proof appears in the queue with OCR values within about a minute | |
| P2 | Open it, check values, pick one invoice, verify | Proof leaves the queue. Invoice shows Verified. Conversation and customer record show it | |
| P3 | One slip paying 2 invoices, with an amount left over | Difference banner shows. Must pick a treatment. Verify works | |
| P4 | Allocate more than an invoice still owes | Verify refused with a clear message | |
| P5 | Send the same slip twice | Second one is flagged "Possible duplicate" with a link to the first | |
| P6 | Slip from a number not linked to an account | "Unknown sender" flag. Link from the proof screen, then continue | |
| P7 | Reject with reason and template (window open, then closed) | Customer gets the template. Reason and reply saved on the proof | |
| P8 | Reject a non-slip photo with reason "Not a payment proof", no message | Leaves the queue, no message sent | |
| P9 | Two agents open the same proof | Second sees "being reviewed by …" and cannot change it | |
| P10 | OCR wrong or blank on a bad photo | Agent can type all values and still verify | |

### Admin
| # | Steps | Expected | Pass |
|---|---|---|---|
| A1 | Invite a user, they sign in, set a password | They appear active with the chosen role | |
| A2 | Deactivate a user | They can no longer sign in to the app. Their history stays | |
| A3 | Admin tries to demote or deactivate themselves | Refused | |
| A4 | Audit log filtered by user and date | Shows verify, reject, link, role changes | |
| A5 | Retention: leave unset, press Purge | Not possible. Preview shows 0 due | |
| A6 | Health page | Cards match reality (last event time, last M3 import, OCR) | |

### Security spot checks (admin + one agent)
| # | Check | Expected | Pass |
|---|---|---|---|
| S1 | Agent opens `/admin/users` by URL | Sent back to the inbox | |
| S2 | Open a media link, wait 2 min, reload that link | Link has expired (signed URL) | |
| S3 | Sign out, press Back | Login screen, no data | |

## 3. Fix list
Keep one table. Severity: **Blocker** (cannot go live), **Major** (needs a workaround), **Minor** (cosmetic or later).

| # | Scenario | What happened | Severity | Owner | Status |
|---|---|---|---|---|---|

## 4. Load test (run by the builder on staging)
```powershell
$env:WA_APP_SECRET = "<the app secret>"
node supabase/tests/load-webhook.mjs https://eqccequskuqchwiufkgq.supabase.co/functions/v1/wa-webhook 500 10 40
```
Then run the three SQL checks it prints. Pass = every request 200, message count equals the unique count, no failed events, queue drained in a few minutes. Clean up with `supabase/tests/load-cleanup.sql`.
Do not run it against production: it writes real rows.

Read-side numbers measured on the dev project (see `supabase/tests/perf-read.sql`, 30k messages, about 20 repeated reads): inbox list 2.8 ms, one thread 0.7 ms, proof queue 3.3 ms, search by phone 42 ms.

## 5. Exit criteria (sign-off)
- Every scenario Pass, or Fail with an accepted workaround written down.
- No open Blocker. No open Major without an owner and date.
- Finance lead confirms the payment-proof flow matches how they work today.
- Admin has done a user invite, an M3 import, and read the Health page without help.

| Role | Name | Date | Signed |
|---|---|---|---|
| Finance lead | | | |
| Admin / IT | | | |
| Business owner | | | |
