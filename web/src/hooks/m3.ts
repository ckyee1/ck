// Customers, M3 invoices, linking and CSV import (Phase 5).
import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const db = supabase! // only used under RequireAuth

export const rm = (n: number | string) => 'RM ' + Number(n).toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const fmtDay = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—')
export const fmtStamp = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
export const digitsOf = (phone: string) => phone.replace(/\D/g, '')

export type InvoiceStatus = 'unpaid' | 'matched' | 'verified'
export type InvoiceRow = { id: string; invoice_no: string; due_date: string | null; total: number; status: InvoiceStatus; verified_amount: number }
export type CustomerHit = { id: string; account: string; name: string; phone: string | null; phone_match: boolean; unpaid: number }
export type LinkRow = {
  id: string
  linked_at: string
  unlinked_at: string | null
  contact: { id: string; phone: string; conversations: { id: string } | { id: string }[] | null }
  by: { name: string } | null
}
export type SyncRun = { id: string; status: 'running' | 'ok' | 'failed'; started_at: string; finished_at: string | null; row_count: number | null; error: string | null }

export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let live = true
    setLoading(true)
    fn().then((d) => { if (live) { setData(d); setError(null) } })
      .catch((e) => { if (live) setError(e instanceof Error ? e.message : String(e?.message ?? e)) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [...deps, tick]) // eslint-disable-line react-hooks/exhaustive-deps
  return { data, loading, error, reload: useCallback(() => setTick((t) => t + 1), []) }
}

const must = <T,>(r: { data: T; error: { message: string } | null }) => {
  if (r.error) throw new Error(r.error.message)
  return r.data
}

export const firstConversationId = (l: LinkRow) => {
  const c = l.contact.conversations
  return Array.isArray(c) ? c[0]?.id : c?.id
}

// ---- sync state -----------------------------------------------------------------
export function useSyncState() {
  const r = useAsync(async () => {
    const runs = must(await db.from('m3_sync_runs').select('*').order('started_at', { ascending: false }).limit(10)) as SyncRun[]
    const s = must(await db.from('settings').select('value').eq('key', 'm3_stale_hours').maybeSingle()) as { value: unknown } | null
    const staleHours = typeof s?.value === 'number' ? s.value : 6 // shortcut: default 6 h, override by settings row m3_stale_hours
    const lastOk = runs.find((x) => x.status === 'ok')
    return { runs, last: runs[0] ?? null, lastOkAt: lastOk?.finished_at ?? null, staleHours }
  }, [])
  return { ...r, reload: r.reload }
}

// Message for the Customer/Invoice views, or null when data is fresh.
export function syncWarning(s: { last: SyncRun | null; lastOkAt: string | null; staleHours: number } | null): string | null {
  if (!s) return null
  if (!s.lastOkAt) return 'No M3 data has been synced yet. Invoices may be missing.'
  const age = (Date.now() - Date.parse(s.lastOkAt)) / 3600e3
  const when = fmtStamp(s.lastOkAt)
  if (s.last?.status === 'failed') return `The last M3 sync failed (${s.last.error ?? 'unknown error'}). Showing data from ${when}. Amounts may be stale.`
  if (age >= s.staleHours) return `M3 sync is ${Math.floor(age)} h old. Last success ${when}. Amounts may be stale.`
  return null
}

// ---- customers -----------------------------------------------------------------
export const findCustomers = async (q: string, phoneDigits = ''): Promise<CustomerHit[]> =>
  must(await db.rpc('find_customers', { p_q: q || null, p_phone: phoneDigits })) as CustomerHit[]

export function useCustomerSearch(q: string) {
  return useAsync(() => findCustomers(q.trim()), [q])
}

export function useCustomerRecord(account: string | undefined) {
  return useAsync(async () => {
    const customer = must(await db.from('m3_customers').select('id,account,name,phone,synced_at').eq('account', account ?? '').maybeSingle()) as
      { id: string; account: string; name: string; phone: string | null; synced_at: string } | null
    if (!customer) return null
    const invoices = must(await db.from('m3_invoice_status').select('id,invoice_no,due_date,total,status,verified_amount')
      .eq('customer_id', customer.id).order('due_date', { ascending: false })) as InvoiceRow[]
    const links = must(await db.from('contact_customer_links')
      .select('id,linked_at,unlinked_at,contact:contacts(id,phone,conversations(id)),by:profiles!linked_by(name)')
      .eq('customer_id', customer.id).order('linked_at', { ascending: false })) as unknown as LinkRow[]
    return { customer, invoices, links }
  }, [account])
}

export function useInvoiceProofs(invoiceId: string | undefined) {
  return useAsync(async () => {
    if (!invoiceId) return []
    const rows = must(await db.from('proof_allocations')
      .select('amount,proof:proofs(id,status,created_at,media:media(filename,mime))').eq('invoice_id', invoiceId)) as unknown as
      { amount: number; proof: { id: string; status: string; created_at: string; media: { filename: string | null; mime: string | null } | null } }[]
    return rows
  }, [invoiceId])
}

// ---- linking -------------------------------------------------------------------
export function useConversationContact(convId: string | undefined) {
  return useAsync(async () => {
    const c = must(await db.from('conversations').select('id,last_inbound_at,contact:contacts(id,phone,wa_name)').eq('id', convId ?? '').maybeSingle()) as unknown as
      { id: string; contact: { id: string; phone: string; wa_name: string | null } } | null
    if (!c) return null
    const last = must(await db.from('messages').select('body,type,created_at').eq('conversation_id', c.id).eq('direction', 'in')
      .order('created_at', { ascending: false }).limit(1)) as { body: string | null; type: string; created_at: string }[]
    const history = must(await db.from('contact_customer_links')
      .select('id,linked_at,unlinked_at,customer:m3_customers(account,name),by:profiles!linked_by(name)')
      .eq('contact_id', c.contact.id).order('linked_at', { ascending: false })) as unknown as
      { id: string; linked_at: string; unlinked_at: string | null; customer: { account: string; name: string }; by: { name: string } | null }[]
    return { conv: c, last: last[0] ?? null, history }
  }, [convId])
}

export async function linkContact(contactId: string, customerId: string): Promise<string | null> {
  const { error } = await db.rpc('link_contact', { p_contact: contactId, p_customer: customerId })
  return error ? error.message : null
}

// ---- import --------------------------------------------------------------------
export type ImportResult = { ok: true; customers: number; invoices: number; skipped: number } | { ok: false; error: string }
export async function importM3(customers: unknown[], invoices: unknown[]): Promise<ImportResult> {
  const { data, error } = await db.rpc('import_m3', { p_customers: customers, p_invoices: invoices })
  return error ? { ok: false, error: error.message } : (data as ImportResult)
}
