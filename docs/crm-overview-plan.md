# WhatsApp Finance CRM — Overview Plan

Date: 2026-12-02 · Status: draft for approval

## 1. Purpose
A CRM for the finance team. It listens to one WhatsApp Business number, keeps every chat and file permanently (within the retention rule), and helps staff match customer payment proofs to invoices.

Main use today: customers send payment proofs (images/PDF); finance matches them to invoices.

## 2. Confirmed requirements (from the project owner)
- Listen to one WhatsApp Business number and keep all incoming chat history.
- Staff reply to customers from inside the CRM (two-way history).
- Payment proofs: staff match each proof to an invoice and mark it verified or rejected; OCR extracts amount, date and reference, and staff confirm the result.
- Scale: large — 20+ staff or 500+ messages/day. Needs assignment/queues and user roles.
- Invoice source: M3 ERP.
- The number runs on the WhatsApp Business app only. It must be migrated to the WhatsApp Cloud API; app access for that number is lost after migration.
- Hosting: no preference (see section 4 for a recommendation).
- Retention: a fixed number of years (N not yet known).

## 3. Approach chosen: B
Self-hosted open-source shared inbox (e.g. Chatwoot) connected to the WhatsApp Cloud API, plus a custom finance module for invoice matching, OCR and M3 sync.

| Option | Trade-off | Decision |
|---|---|---|
| A. Full custom build | Exact fit and full control, but slowest; inbox, assignment and search all built from scratch | Rejected |
| B. Inbox + finance module | Fast working inbox, data owned in-house; must fit the inbox's data model | **Chosen** |
| C. Hosted SaaS (Wati, respond.io, etc.) | Least build, but vendor holds data, high per-seat cost at 20+ staff, weak ERP/OCR matching | Rejected |

## 4. Architecture (high level)
```
Customer → WhatsApp Cloud API → webhook → shared inbox → database + file storage
                                                │
                              finance module ───┤ reads invoices from M3
                                                │ runs OCR on proofs
                                                └ writes match status to conversation/customer record
```
Hosting recommendation (my proposal, not yet agreed): managed cloud in a region that satisfies PDPA, with daily backups and object storage for media. To be confirmed in P0.

## 5. Phases
- **P0 Prep** — Meta business verification, number migration plan, provider choice, hosting decision, retention period.
- **P1 Archive** — receive and store all messages and media; search by customer and date.
- **P2 Reply** — staff reply in the CRM; assignment, roles; 24-hour reply window and message templates.
- **P3 Finance** — link customer to account; import M3 invoices; proof-to-invoice matching; OCR; verify/reject workflow.
- **P4 Hardening** — backups, audit log, retention/purge job, monitoring.

## 6. Goals, non-goals, anti-goals
- **Goal:** no message or proof is ever lost.
- **Non-goals (for now):** chatbot, marketing broadcasts, full sales-pipeline CRM.
- **Anti-goal:** a system that drops, edits or silently deletes history.

## 7. Risks
- Number migration causes downtime and ends use of the WhatsApp Business app on that number.
- WhatsApp 24-hour reply window: outside it, only approved templates can be sent.
- OCR accuracy on photographed or low-quality slips.
- M3 integration access and method are unconfirmed.
- Large scale needs proper hosting, backups and monitoring.
- PDPA (Malaysia): personal data and bank slips need access control and a retention policy.

## 8. Open questions
1. Retention period: how many years (N)?
2. M3 integration: API, database access, or file export?
3. Which WhatsApp provider (Meta direct or a BSP)?
4. Hosting: confirm cloud vs on-premise.
5. Who builds and maintains the system?
6. Which message templates are needed (e.g. payment received, proof rejected)?
7. How is a customer matched to an account (phone number, other key)?

## 9. Next step
Approve this overview, then write the detailed design and implementation plan, starting with P0.
