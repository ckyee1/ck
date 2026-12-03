# Flow: Customer and M3 Invoice

Source: `crm-overview-plan.md` (phase P3 Finance) · Date: 2026-12-02 · Status: draft, input for Claude Design

## 1. Scope
- **Role:** Agent (finance staff).
- **Platform:** desktop web only.
- **Detail level:** high-level.

## 2. Goal
Every WhatsApp contact can be linked to a customer account, and the agent can see that customer's M3 invoices and their payment status.

## 3. Main flow: link customer to account
1. Agent opens a conversation from an unlinked phone number.
2. Agent opens **Link to account**.
3. Agent searches M3 customers.
4. Agent selects the account and confirms.
5. Conversation and customer record now show the account.

## 4. Invoice view flow
1. Agent opens the customer record.
2. CRM shows the customer's M3 invoices with status: unpaid, matched, verified.
3. Agent opens an invoice to see its linked payment proofs and conversation.
4. CRM shows when invoices were last synced from M3.

## 5. Exception flows
| Case | Expected behaviour |
|---|---|
| No matching M3 customer | Agent sees "not found" and can leave the contact unlinked. |
| Phone number matches several accounts | Agent chooses the right account. |
| M3 sync is stale or failed | Invoice view shows the last sync time and a warning. |
| Wrong link made | Agent can change the link. The change is kept in history. |

## 6. Key screens
| Screen | Purpose |
|---|---|
| Customer record | Contact details, linked account, invoices, conversations, proofs. |
| Link to account | Search and select an M3 customer for a contact. |
| Invoice list | Customer invoices with status and sync time. |
| Invoice detail | One invoice with its linked proofs. |

## 7. Open items that affect UI
- How M3 data is read (API, database, file export). This decides how fresh invoices are.
- Which key matches a contact to an account (phone number or another key).
