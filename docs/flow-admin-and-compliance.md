# Flow: Admin and Compliance

Source: `crm-overview-plan.md` (phases P0 Prep, P2 roles, P4 Hardening) · Date: 2026-12-02 · Status: draft, input for Claude Design

## 1. Scope
- **Role:** Admin. The overview requires user roles but names none. This file assumes an Admin role for system settings. Confirm the role list.
- **Platform:** desktop web only.
- **Detail level:** high-level.

## 2. Goal
Run the system safely: control who can see what, keep history for the agreed retention period, and prove nothing was changed or lost.

## 3. Flows

### 3.1 User and role management
1. Admin opens **Users**.
2. Admin adds a user, assigns a role and a queue.
3. Admin can deactivate a user. Their history stays.

### 3.2 Message template management
1. Admin opens **Templates**.
2. Admin sees each template with its approval state from WhatsApp.
3. Agents can only use approved templates.

### 3.3 Retention and purge
1. Admin sets the retention period (N years, not yet known).
2. CRM shows what will be purged and when.
3. Purge runs as a scheduled job. Admin sees a purge log.

### 3.4 Audit log
1. Admin opens **Audit log**.
2. Admin filters by user, action and date.
3. Entries cannot be edited or deleted.

### 3.5 System health
1. Admin opens **Health**.
2. Admin sees WhatsApp connection, M3 sync, OCR, backup and storage status.
3. Failures show a warning.

### 3.6 Number migration (one-time, P0)
1. Admin sees a migration checklist: Meta business verification, provider choice, cut-over plan.
2. CRM shows migration status.
3. The checklist warns that after migration the WhatsApp Business app can no longer use the number.

## 4. Exception flows
| Case | Expected behaviour |
|---|---|
| Purge would delete data | Admin must confirm in full. The action is logged and cannot be undone. |
| WhatsApp webhook down | Health screen shows an error. No messages should be lost once it recovers. |
| Backup failed | Health screen shows a warning with the last good backup time. |

## 5. Key screens
| Screen | Purpose |
|---|---|
| Users and roles | Add, change, deactivate users. |
| Templates | View template list and approval state. |
| Retention settings | Set period, preview and review purges. |
| Audit log | Read-only action history. |
| Health | Status of integrations, backup and storage. |
| Migration checklist | Track number migration steps. |

## 6. Open items that affect UI
- Retention period N.
- Full role list and permissions.
- Hosting choice and backup approach.
- Which message templates exist.
- PDPA access-control rules for bank slips.
