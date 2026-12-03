# Flow: Inbox and Reply

Source: `crm-overview-plan.md` (phases P1 Archive, P2 Reply) · Date: 2026-12-02 · Status: draft, input for Claude Design

## 1. Scope
- **Role:** Agent (finance staff). Assignment is shown from the agent's side only.
- **Platform:** desktop web only.
- **Detail level:** high-level.

## 2. Goal
Agents see every WhatsApp conversation, find any past message or file, and reply from inside the CRM. History is never dropped, edited or silently deleted.

## 3. Main flow: receive and reply
1. Customer sends a WhatsApp message or file.
2. CRM stores it permanently and adds the conversation to the **Inbox**.
3. Conversation is assigned to an agent or queue.
4. Agent opens the conversation and reads the thread.
5. Agent types a reply and sends it.
6. Reply appears in the thread with its delivery state.

## 4. Search flow
1. Agent opens **Search**.
2. Agent searches by customer and date range.
3. Agent opens a result and lands on that message in the thread.
4. Files in the thread can be opened and viewed.

## 5. Exception flows
| Case | Expected behaviour |
|---|---|
| 24-hour reply window closed | Free-text reply is blocked. Agent picks an approved message template instead. |
| Message fails to send | Thread shows the failure. Agent can retry. |
| Conversation not assigned to me | Agent can view it. Taking it over follows assignment rules. |
| Customer not linked to an account | Conversation shows the customer by phone number only. |

## 6. Key screens
| Screen | Purpose |
|---|---|
| Inbox | List of conversations with assignment and queue filters. |
| Conversation thread | Full history, files, reply box, 24-hour window indicator. |
| Template picker | Choose an approved template when the window is closed. |
| Search | Find messages and files by customer and date. |

## 7. Open items that affect UI
- Which message templates exist.
- Assignment rules and queue names (overview says queues are needed, not how they work).
- How a customer is matched to an account.
