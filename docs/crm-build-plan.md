# WhatsApp Finance CRM — Build Plan (phased)

Date: 2026-12-03 · Status: draft for approval · Saved to: `docs/crm-build-plan.md` after approval
Inputs: `docs/crm-overview-plan.md`, `docs/flow-*.md` (4 files), Claude Design canvas "WhatsApp Finance CRM" (9 artboards, HelixCRM design system)

## 1. Context
Overview plan picked self-hosted Chatwoot + custom finance module. Owner has since chosen **Supabase (backend) + Netlify (frontend host)** and has UI mockups in Claude Design. Decision confirmed: **drop Chatwoot, build custom on Supabase**. Frontend: **Vite + React + TypeScript**. UI generation is not finished; this plan builds on the existing 9 screens and leaves room for new ones.

Supabase project: `https://eqccequskuqchwiufkgq.supabase.co` (anon/service keys go in Netlify/Supabase env vars only, never in repo or docs).

## 2. Existing UI (Claude Design) — what we port
Format: `.dc.html` artboards (custom DCLogic runtime, plain HTML + `app.css` + `ds/helixcrm/components/bundle.css` + `tokens.json`). Not deployable as-is; port to React. Mock data is placeholder.

| Artboard | Route | Flow | Notes |
|---|---|---|---|
| Main (Inbox + thread + template picker) | `/inbox`, `/inbox/:convId` | inbox-and-reply | Has working local state: send, delivery states, 24h toggle, retry |
| Search | `/search` | inbox-and-reply | static |
| ProofQueue | `/proofs` | proof-matching | static |
| ProofReview (OCR + invoice picker) | `/proofs/:id` | proof-matching | static; partial/over-payment banner already designed |
| RejectDialog | modal on `/proofs/:id` | proof-matching | static |
| Customer (record + invoices + detail panel) | `/customers/:id` | customer-invoice | stale-sync banner designed |
| LinkAccount | modal/route from thread + customer | customer-invoice | static |
| AdminHealth (health + migration checklist) | `/admin/health` | admin | static |
| AdminRetention (retention + audit log) | `/admin/retention`, `/admin/audit` | admin | static |

**Missing from UI (to design later, not blocking):** login, Users & roles, Templates admin, duplicate-proof warning, unknown-sender flow inside proof review, empty/error/loading states, purge confirm dialog. Phases below flag where each is needed.

## 3. Architecture
```
Customer → WhatsApp Cloud API → Supabase Edge Function `wa-webhook` (verify signature)
                                   ├─ insert message → Postgres
                                   ├─ download media → Storage bucket `wa-media` (private)
                                   └─ proof detected → enqueue OCR (pgmq / table + Edge Function `ocr-proof`)
Browser (React SPA on Netlify) ⇄ supabase-js: Auth, RLS-protected tables, Realtime (inbox), signed URLs (media)
Edge Function `wa-send` → WhatsApp Cloud API (replies/templates, status callbacks via webhook)
M3 → `m3_customers` / `m3_invoices` via adapter (CSV first, API/DB when confirmed)
pg_cron → retention purge, M3 sync check, health heartbeat
```
- Webhook lives on Supabase (not Netlify): stable public URL, `verify_jwt=false`, validates `X-Hub-Signature-256`, returns 200 fast, stores raw payload first (no lost messages).
- Region: Supabase Singapore (`ap-southeast-1`) for PDPA/latency. Confirm project region in P0.
- OCR: vision LLM via Edge Function returning JSON `{amount,date,reference,confidence}`; staff always confirm. Engine choice confirmed in P0 (alternatives: Google Vision, AWS Textract).
- Netlify: static build, SPA redirect (`/* /index.html 200`), env vars `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, deploy previews per branch. Secrets (WhatsApp token, OCR key, service role) only in Supabase function secrets.

## 4. Data model (Postgres, all tables RLS on)
`profiles`(user_id, name, role, active) · `queues` · `queue_members`
`contacts`(phone E.164, wa_name) · `customers`(m3_account, name) · `contact_customer_links`(contact, customer, linked_by, linked_at, unlinked_at — history kept)
`conversations`(contact, assignee, queue, status, last_inbound_at → 24h window)
`messages`(conversation, direction, wa_message_id, type, body, status[sending/sent/delivered/read/failed], error, raw jsonb, created_at) — insert-only, no update/delete policy except status
`media`(message, storage_path, mime, size, sha256) — sha256 drives duplicate-proof detection
`wa_templates`(name, language, body, approval_state, synced_at)
`proofs`(message/media, conversation, status[new/in_review/verified/rejected], ocr jsonb, amount, paid_date, reference, reject_reason, reject_template_msg, handled_by, handled_at)
`proof_allocations`(proof, invoice, amount) · `proof_difference`(proof, treatment[credit/apply/refund])
`m3_customers` · `m3_invoices`(status derived: unpaid/matched/verified) · `m3_sync_runs`(status, started, finished, rows)
`audit_log`(actor, action, entity, entity_id, before, after, at) — append-only (trigger blocks UPDATE/DELETE; revoke from all roles)
`settings`(retention_years, …) · `purge_log` · `health_checks` · `migration_steps`

Roles (assumed, confirm): `agent`, `finance_lead`, `admin`. Agent sees all conversations (flow says view-only if not assigned); only admin touches users/templates/retention.

## 5. Phases

### Phase 0 — Decisions and accounts (1 wk, parallel with P1)
Goal: unblock design/code choices.
- Confirm open questions: retention N years, M3 read method (API/DB/file), WhatsApp provider (Meta direct recommended) and Meta Business verification start, role list, template list, customer↔account match key.
- Create: GitHub repo, Netlify site, Supabase env split (dev + prod, or branch DB), Meta developer app with test number.
- Record decisions in `docs/decisions.md`.
Exit: decisions logged; test WhatsApp number can hit a throwaway webhook.

### Phase 1 — Port UI to React, deploy to Netlify (1–1.5 wk)
Goal: all 9 screens clickable in production hosting, mock data, same look.
- Scaffold Vite + React + TS + React Router. Copy `app.css`, `bundle.css`, tokens (CSS variables, light+dark) verbatim. Fonts: Plus Jakarta Sans.
- Extract shared components from the mockups: `AppShell` (top nav), `Card`, `Badge`, `Chip`, `Row`(`.hx-tr`), `Banner`, `Field/Input`, `Radio`, `Dialog`, `Stat`, `Panel`.
- One page component per artboard (table in §2). Port Main's local state logic (send/retry/24h toggle) as the first real component; keep it behind a data hook so it can be swapped for Supabase.
- Mock data in `src/mocks/`, accessed only through hooks (`useConversations`, `useProofs`, …) — the seam for P3+.
- `netlify.toml`: build command, publish `dist`, SPA redirect. Connect repo, enable deploy previews.
Exit: production URL on Netlify shows all screens; keyboard + focus ring + contrast preserved from design.

### Phase 2 — Foundation: schema, auth, roles (1 wk)
- Migrations in `supabase/migrations/` (tables §4), RLS policies per role, audit trigger helper, storage bucket + policies.
- Supabase Auth (email+password or magic link; confirm), `profiles` sync trigger, role claims in JWT.
- React: login page (new design), auth guard, role-based nav (hide Admin for non-admin).
- Seed: dev users per role, sample queues.
- RLS tests (pgTAP or SQL scripts): agent cannot edit/delete messages or audit rows; non-admin cannot read admin tables.
Exit: login works in deployed app; RLS tests green; anon key cannot read anything.

### Phase 3 — Archive: receive, store, search (1.5 wk) — maps to overview P1
- Edge Function `wa-webhook`: GET verify challenge; POST validates signature, stores raw payload, upserts contact/conversation, inserts message, downloads media to Storage (sha256), idempotent on `wa_message_id`. Retry-safe; failures land in a dead-letter table, never dropped.
- Status callbacks update `messages.status`.
- Wire Inbox list/thread to Supabase (replace mock hooks), Realtime subscription on `messages`/`conversations`, signed-URL media viewer (PDF/image).
- Search: Postgres full-text + trigram on message text; filters customer + date range; result opens thread scrolled to the message. (`pg_trgm`, GIN index.)
- Not-linked contact shows phone number only (as designed).
Exit: real test number message + image appears in Inbox within seconds, file opens, search finds it; replayed webhook creates no duplicate.

### Phase 4 — Reply, assignment, templates (1.5 wk) — maps to overview P2
- Edge Function `wa-send`: free text when `now - last_inbound_at < 24h`, else template only (server enforces, UI mirrors). Store message as `sending`, update on callback, retry endpoint for `failed`.
- Real 24h window banner (replace toggle) and Template picker backed by `wa_templates` (read-only list synced from Meta in P7; seed manually until then).
- Assignment: queues, auto-assign rule (round-robin or manual claim — confirm), "Mine / Queue / Unassigned" chips live, take-over rule for non-assigned conversations.
- Realtime delivery ticks in thread.
Exit: two agents reply on separate conversations; window-closed blocks free text server-side; failed send can be retried; audit entries written for assign/take-over.

### Phase 5 — Customers and M3 invoices (1–1.5 wk)
- M3 adapter v1: CSV upload (admin) or scheduled file drop → `m3_customers`, `m3_invoices`, `m3_sync_runs`. Keep interface the same so API/DB swap later (open item).
- Customer record page and Invoice list/detail wired; invoice status derived from `proof_allocations`.
- Link-to-account: search `m3_customers`, handle none/multiple matches, change link keeps history.
- Stale-sync banner driven by `m3_sync_runs` (threshold e.g. 6 h, configurable).
Exit: link a contact, see its invoices, stale banner appears when last sync is old; relink visible in history.

### Phase 6 — Payment proof matching (2 wk) — maps to overview P3
- Proof detection: image/PDF inbound from a linked or unlinked sender → `proofs(new)` + Proof queue (live).
- Edge Function `ocr-proof` (async, retried): fills `ocr` + confidence; UI shows result next to slip, all fields editable.
- Duplicate check: same sha256 or same (amount, reference, date) → warning with link to earlier proof.
- Invoice picker: multi-select, split amount across invoices, over/under difference banner with treatment (credit / apply / refund), unknown-sender → Link-to-account inline.
- Verify: single DB transaction (RPC) writes allocations, status, audit, updates invoice status, removes from queue. Reject: reason + template send via `wa-send` (window-closed state shown), reason and reply saved on proof.
- Claim/lock a proof while an agent reviews it (avoid double handling).
Exit: end-to-end — send slip on WhatsApp, appears in queue, OCR, match 2 invoices with a difference, verify; second flow: reject with template; nothing silently lost; duplicate warning works.

### Phase 7 — Admin, compliance, hardening (1.5–2 wk) — maps to overview P4
- Users & roles page (new UI): invite, role, queue, deactivate (history stays).
- Templates page: sync approval state from Meta; agents see approved only.
- Retention: setting N years, preview of what will purge and when, `pg_cron` purge job (soft-confirm in full, logs to `purge_log` + audit), purge never runs until N is set.
- Audit log page: filter by user/action/date, read-only, append-only enforced in DB.
- Health page: heartbeat checks (webhook last received, M3 sync, OCR queue/errors, backup age, storage use). Warning states.
- Migration checklist (steps + status in `migration_steps`).
- Backups: enable Supabase PITR/daily backups, test a restore into a scratch project; storage bucket backup/copy plan.
- Monitoring/alerts: Supabase logs + uptime ping on webhook; error tracking (e.g. Sentry) on SPA.
- PDPA: access-control review for slips, private bucket + short-lived signed URLs, data-subject deletion procedure documented.
Exit: admin tasks work; restore drill done; purge dry-run verified on test data.

### Phase 8 — UAT and number cut-over (1–2 wk)
- UAT with real finance staff on staging number; fix list; load test ~500 msgs/day × 20 agents (script inserting webhook payloads).
- Cut-over: Meta business verification done, migrate production number to Cloud API (WhatsApp Business app stops working on it — warn staff), switch webhook, freeze window, monitor 48 h.
- Runbook + handover docs.
Exit: production number live, rollback plan written, support owner named.

## 6. Timeline (rough, one builder)
P0 1w (∥P1) → P1 1.5w → P2 1w → P3 1.5w → P4 1.5w → P5 1.5w → P6 2w → P7 2w → P8 1.5w ≈ **12–13 weeks**. Meta verification and number migration have external lead time: start in P0.
UI design finishing runs in parallel; each phase lists the screens it needs.

## 7. Repo layout
```
/docs                      plans + decisions
/web                       Vite React TS app (Netlify)
  src/{pages,components,hooks,mocks,styles}
/supabase
  migrations/  functions/{wa-webhook,wa-send,ocr-proof,m3-import}/  seed.sql  tests/
netlify.toml
```

## 8. Risks specific to this stack
- Edge Function limits (timeouts, memory) on media download/OCR → async queue, small functions, retries.
- Realtime + RLS cost at 20+ users: subscribe per conversation/queue, not whole table.
- Storage growth (slips, PDFs): size/lifecycle plan; retention purge must delete Storage objects too.
- Webhook idempotency and ordering (Meta retries, out-of-order status).
- Anon key is public by design → every table needs correct RLS; test it (P2).
- Mock-to-real swap: keep all data access behind hooks from P1.
- Existing risks from overview (migration downtime, 24h window, OCR quality, M3 access, PDPA) unchanged.

## 9. Verification (per phase, end-to-end)
- P1: `npm run build`, open Netlify URL, click all 9 routes, compare to Claude Design canvas.
- P2: RLS test scripts; try anon + wrong-role queries with supabase-js.
- P3/P4: send real messages from a test phone; replay webhook payload twice; kill/restore webhook and confirm no loss.
- P5/P6: scripted scenario set (one-to-many, partial, over, unknown sender, duplicate, reject outside window).
- P7: restore drill, purge dry-run, audit immutability test (UPDATE/DELETE must fail).
- P8: load test + UAT sign-off checklist.

## 10. Next step after approval
Write this to `docs/crm-build-plan.md` and `docs/decisions.md` (open-question log), then start Phase 1 (scaffold + port UI).
