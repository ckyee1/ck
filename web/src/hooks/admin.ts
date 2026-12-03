// Admin screens (Phase 7): users, templates, retention, audit, health, migration checklist.
// Every write is guarded server-side (RLS for admins, RPCs, or admin-only edge functions); the UI only mirrors it.
import { supabase } from '../lib/supabase'
import { rm, useAsync } from './m3'

const db = supabase! // only used under RequireAuth

const must = <T,>(r: { data: T; error: { message: string } | null }) => {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

// functions.invoke hides the JSON body of non-2xx responses in error.context
async function callFn<T>(name: string, body: Record<string, unknown>): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const { data, error } = await db.functions.invoke(name, { body })
  if (!error) return { ok: true, data: data as T }
  // deno-lint-ignore no-explicit-any
  const ctx = (error as any).context
  const msg = ctx && typeof ctx.json === 'function' ? (await ctx.json().catch(() => null))?.error : null
  return { ok: false, error: msg ?? error.message }
}
const msgOf = (e: { message: string } | null) => (e ? e.message : null)

export const fmtBytes = (n: number) => (n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.ceil(n / 1e3) + ' KB')

// ---- users and queues ------------------------------------------------------------
export type Role = 'agent' | 'finance_lead' | 'admin'
export type UserRow = { user_id: string; name: string; email: string | null; role: Role; active: boolean; created_at: string }
export type Queue = { id: string; name: string }
export const ROLE_LABEL: Record<Role, string> = { agent: 'Agent', finance_lead: 'Finance lead', admin: 'Admin' }

export function useUsers() {
  return useAsync(async () => {
    const users = must(await db.from('profiles').select('user_id,name,email,role,active,created_at').order('created_at')) as UserRow[]
    const queues = must(await db.from('queues').select('id,name').order('name')) as Queue[]
    const members = must(await db.from('queue_members').select('queue_id,user_id')) as { queue_id: string; user_id: string }[]
    return { users, queues, members }
  }, [])
}

export async function updateUser(id: string, patch: { role?: Role; active?: boolean; name?: string }) {
  const { data, error } = await db.from('profiles').update(patch).eq('user_id', id).select('user_id')
  if (error) return error.message
  return data.length ? null : 'Not allowed' // RLS hides rows from non-admins instead of raising
}
export const inviteUser = (email: string, name: string, role: Role) => callFn<{ user_id: string }>('admin-invite-user', { email, name, role })
export async function addQueue(name: string) { return msgOf((await db.from('queues').insert({ name: name.trim() })).error) }
export async function setMember(queue_id: string, user_id: string, on: boolean) {
  const q = on ? db.from('queue_members').insert({ queue_id, user_id }) : db.from('queue_members').delete().eq('queue_id', queue_id).eq('user_id', user_id)
  return msgOf((await q).error)
}

// ---- templates -----------------------------------------------------------------------
export type TemplateState = 'pending' | 'approved' | 'rejected' | 'paused'
export type TemplateRow = { id: string; name: string; language: string; body: string; approval_state: TemplateState; synced_at: string | null }
export const TEMPLATE_STATES: TemplateState[] = ['pending', 'approved', 'rejected', 'paused']

export function useAllTemplates() {
  return useAsync(async () => must(await db.from('wa_templates').select('*').order('name')) as TemplateRow[], [])
}
export async function addTemplate(t: { name: string; language: string; body: string; approval_state: TemplateState }) {
  return msgOf((await db.from('wa_templates').insert(t)).error)
}
export async function setTemplateState(id: string, approval_state: TemplateState) {
  return msgOf((await db.from('wa_templates').update({ approval_state }).eq('id', id)).error)
}
export const syncTemplates = () => callFn<{ synced: number }>('wa-sync-templates', {})

// ---- retention -------------------------------------------------------------------------
export type RetentionPreview = { years: number | null; cutoff: string | null; messages: number; files: number; bytes: number; blocked: number }
export type PurgeSchedule = { enabled: boolean; hour_utc: number }
export type PurgeRow = { id: string; ran_at: string; messages_deleted: number; files_deleted: number; actor: string | null }

export function useRetention() {
  return useAsync(async () => {
    const preview = must(await db.rpc('retention_preview')) as RetentionPreview
    const log = must(await db.from('purge_log').select('*').order('ran_at', { ascending: false }).limit(20)) as PurgeRow[]
    const names = must(await db.from('profiles').select('user_id,name')) as { user_id: string; name: string }[]
    const sch = must(await db.from('settings').select('value').eq('key', 'purge_schedule').maybeSingle()) as { value: PurgeSchedule } | null
    return { preview, log, schedule: sch?.value ?? { enabled: false, hour_utc: 19 }, names: new Map(names.map((n) => [n.user_id, n.name])) }
  }, [])
}
export async function setRetentionYears(years: number | null) { return msgOf((await db.rpc('set_retention_years', { p_years: years })).error) }
export async function setPurgeSchedule(enabled: boolean, hourUtc: number) { return msgOf((await db.rpc('set_purge_schedule', { p_enabled: enabled, p_hour_utc: hourUtc })).error) }
export const runPurge = (confirm: string) => callFn<{ messages: number; files: number; more: boolean }>('retention-purge', { confirm })

// ---- erase one contact (data-subject request) ---------------------------------------------
export type SubjectPreview = { phone: string; messages: number; files: number; verified_proofs: number }
export async function findContacts(q: string) {
  const { data, error } = await db.from('contacts').select('id,phone,wa_name').ilike('phone', `%${q}%`).limit(8)
  if (error) throw error
  return data as { id: string; phone: string; wa_name: string | null }[]
}
export async function subjectPreview(id: string) { return must(await db.rpc('subject_preview', { p_contact: id })) as SubjectPreview }
export const eraseSubject = (contact_id: string, confirm: string) => callFn<{ messages: number; files: number }>('subject-erase', { contact_id, confirm })

// ---- audit -----------------------------------------------------------------------------
export type AuditRow = { id: number; actor: string | null; action: string; entity: string; entity_id: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null; at: string }
export const AUDIT_AREAS: [string, string][] = [
  ['proofs', 'Proofs'], ['proof_allocations', 'Proof allocations'], ['profiles', 'Users'], ['settings', 'Settings'],
  ['contact_customer_links', 'Account links'], ['conversations', 'Assignments'], ['queue_members', 'Queues'], ['purge_log', 'Purges'], ['contacts', 'Erasures'],
]

export function useAudit(f: { actor: string; entity: string; from: string; to: string }) {
  return useAsync(async () => {
    let q = db.from('audit_log').select('*').order('at', { ascending: false }).limit(300)
    if (f.actor) q = q.eq('actor', f.actor)
    if (f.entity) q = q.eq('entity', f.entity)
    if (f.from) q = q.gte('at', new Date(f.from + 'T00:00:00').toISOString())
    if (f.to) q = q.lt('at', new Date(new Date(f.to + 'T00:00:00').getTime() + 864e5).toISOString())
    const rows = must(await q) as AuditRow[]
    const names = must(await db.from('profiles').select('user_id,name')) as { user_id: string; name: string }[]
    return { rows, names: new Map(names.map((n) => [n.user_id, n.name])), users: names }
  }, [f.actor, f.entity, f.from, f.to])
}

export function auditText(r: AuditRow): { action: string; target: string } {
  const a = r.after ?? {}
  const b = r.before ?? {}
  const num = (v: unknown) => (typeof v === 'number' || typeof v === 'string' ? rm(v) : '')
  switch (`${r.entity}:${r.action}`) {
    case 'proofs:UPDATE': {
      const s = a.status as string
      return {
        action: s === 'verified' ? 'Verified proof' : s === 'rejected' ? 'Rejected proof' : s === 'in_review' ? 'Opened proof for review' : 'Released proof',
        target: [a.amount != null ? num(a.amount) : '', (a.reference as string) ?? '', s === 'rejected' ? (a.reject_reason as string) ?? '' : ''].filter(Boolean).join(' · ') || String(r.entity_id),
      }
    }
    case 'proof_allocations:INSERT': return { action: 'Applied proof to invoice', target: num(a.amount) }
    case 'proof_difference:INSERT': return { action: `Recorded difference (${a.treatment})`, target: num(a.amount) }
    case 'profiles:INSERT': return { action: 'User created', target: String(a.email ?? a.name ?? '') }
    case 'profiles:UPDATE':
      if (b.active !== a.active) return { action: a.active ? 'Activated user' : 'Deactivated user', target: String(a.name ?? '') }
      if (b.role !== a.role) return { action: `Changed role to ${ROLE_LABEL[a.role as Role] ?? a.role}`, target: String(a.name ?? '') }
      return { action: 'Updated user', target: String(a.name ?? '') }
    case 'settings:INSERT': case 'settings:UPDATE': return { action: 'Changed setting', target: `${r.entity_id} = ${JSON.stringify(a.value)}` }
    case 'contact_customer_links:INSERT': return { action: 'Linked contact to account', target: String(a.contact_id ?? '') }
    case 'contact_customer_links:UPDATE': return { action: 'Unlinked contact from account', target: String(a.contact_id ?? '') }
    case 'conversations:UPDATE': return { action: 'Changed assignment', target: String(r.entity_id) }
    case 'queue_members:INSERT': return { action: 'Added user to queue', target: String(a.user_id ?? '') }
    case 'queue_members:DELETE': return { action: 'Removed user from queue', target: String(b.user_id ?? '') }
    case 'purge_log:PURGE': return { action: 'Ran purge', target: `${a.messages} messages, ${a.files} files` }
    default: return { action: `${r.action} ${r.entity}`, target: String(r.entity_id ?? '') }
  }
}

// ---- health and migration -------------------------------------------------------------------
export type HealthSnapshot = {
  webhook_last: string | null; webhook_failed: number; ocr_failed_24h: number; ocr_waiting: number
  files: number; bytes: number; last_purge: string | null
}
export function useHealth() {
  return useAsync(async () => must(await db.rpc('health_snapshot')) as HealthSnapshot, [])
}

// ---- alerts (Phase 11) ---------------------------------------------------------------
export type AlertRow = { id: string; kind: string; detail: string; first_seen: string; last_seen: string; notified_at: string | null; resolved_at: string | null }
export const ALERT_LABELS: Record<string, string> = {
  webhook_failing: 'WhatsApp events failing', webhook_silent: 'No WhatsApp messages arriving', send_failing: 'Replies failing to send', ocr_stuck: 'OCR not finishing',
  ocr_failing: 'OCR failing', m3_failed: 'M3 import failed', m3_stale: 'M3 data is stale', purge_stalled: 'Automatic purge not running',
  purge_call_failed: 'Scheduled purge call failed', restore_drill_overdue: 'Restore test overdue',
}
export function useAlerts() {
  return useAsync(async () => {
    const open = must(await db.from('alerts').select('*').is('resolved_at', null).order('first_seen')) as AlertRow[]
    const email = must(await db.from('settings').select('value').eq('key', 'alert_email').maybeSingle()) as { value: unknown } | null
    const sil = must(await db.from('settings').select('value').eq('key', 'webhook_silence').maybeSingle()) as { value: SilenceCfg } | null
    const holidays = must(await db.from('alert_holidays').select('*').gte('day', new Date().toISOString().slice(0, 10)).order('day')) as Holiday[]
    const drill = must(await db.from('settings').select('value').eq('key', 'restore_drill').maybeSingle()) as { value: { at: string; note: string | null } } | null
    return { open, email: typeof email?.value === 'string' ? email.value : '', silence: sil?.value ?? DEFAULT_SILENCE, holidays, drill: drill?.value ?? null }
  }, [])
}
export async function recordRestoreDrill(note: string) { return msgOf((await db.rpc('record_restore_drill', { p_note: note })).error) }
export type SilenceCfg = { enabled: boolean; hours: number; days: number[]; start: string; end: string }
export type Holiday = { day: string; label: string }
export const DEFAULT_SILENCE: SilenceCfg = { enabled: false, hours: 2, days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }
export async function setWebhookWindow(days: number[], start: string, end: string) { return msgOf((await db.rpc('set_webhook_window', { p_days: days, p_start: start, p_end: end })).error) }
export async function addHoliday(day: string, label: string) { return msgOf((await db.from('alert_holidays').upsert({ day, label: label.trim() })).error) }
export async function removeHoliday(day: string) { return msgOf((await db.from('alert_holidays').delete().eq('day', day)).error) }
export async function setWebhookSilence(enabled: boolean, hours: number) { return msgOf((await db.rpc('set_webhook_silence', { p_enabled: enabled, p_hours: hours })).error) }
export async function setAlertEmail(email: string) { return msgOf((await db.rpc('set_alert_email', { p_email: email })).error) }
export const sendTestAlert = () => callFn<{ sent: boolean }>('alert-send', { test: true })

export type StepState = 'done' | 'warn' | 'todo'
export type MigrationStep = { n: number; title: string; note: string | null; state: StepState }
export function useMigration() {
  return useAsync(async () => must(await db.from('migration_steps').select('*').order('n')) as MigrationStep[], [])
}
export async function updateStep(n: number, patch: { state?: StepState; note?: string }) {
  return msgOf((await db.from('migration_steps').update(patch).eq('n', n)).error)
}
