# Flow: Payment Proof Matching

Source: `crm-overview-plan.md` (phase P3 Finance) · Date: 2026-12-02 · Status: draft, input for Claude Design

## 1. Scope
- **Role:** Agent (finance staff) only.
- **Platform:** desktop web only.
- **Detail level:** high-level (goal, main steps, key screens). No field-level specs.

## 2. Goal
Every payment proof a customer sends over WhatsApp ends as **Verified** or **Rejected**, linked to the right invoice(s). No proof is lost or silently dropped.

## 3. Main flow
1. Customer sends an image or PDF on WhatsApp.
2. CRM auto-detects it as a payment proof and adds it to the **Proof queue**.
3. Agent opens a proof from the queue.
4. CRM shows the proof next to OCR results: amount, date, reference.
5. Agent checks the OCR result against the image and corrects any value.
6. Agent selects the customer and the matching invoice(s) from M3 data.
7. Agent chooses **Verify** or **Reject**.
8. CRM writes the status to the conversation and customer record. The proof leaves the queue.

## 4. Exception flows
| Case | Expected behaviour |
|---|---|
| One proof pays many invoices | Agent selects several invoices and splits the amount across them. |
| Partial or over payment | CRM flags the difference between proof amount and invoice total. Agent confirms how it is recorded before verifying. |
| Unknown sender | Phone number is not linked to a customer account. Agent links it to an account, then continues the main flow. |
| Duplicate proof | CRM warns that a similar proof exists. Agent opens the earlier one and decides to reject or continue. |

## 5. Reject sub-flow
1. Agent selects **Reject**.
2. Agent picks a reason.
3. Agent sends an approved message template to the customer.
4. If the 24-hour reply window is closed, only the template can be sent. The reject dialog must make this clear.
5. Reason and reply are saved on the proof record.

## 6. Key screens
| Screen | Purpose |
|---|---|
| Proof queue | List of unprocessed proofs for agents to pick from. |
| Proof review | Proof image/PDF beside OCR values; agent edits and confirms. |
| Invoice picker | Choose customer and one or more M3 invoices; shows amount difference. |
| Reject dialog | Choose reason, preview and send template reply, show 24-hour window state. |
| Link sender to account | Resolve an unknown sender to a customer account. |

## 7. Open items that affect UI
Taken from the overview plan, section 8. Not decided yet:
- How M3 invoices are read (API, database, file export). This affects how fresh the invoice picker data is.
- Which message templates exist (e.g. proof rejected).
- How a customer is matched to an account (phone number or another key).
