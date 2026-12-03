// Proof queue, review, verify and reject (Phase 6). Every state change goes through an RPC; the DB enforces the rules.
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useLive } from './inbox'
import type { InvoiceRow } from './m3'

const db = supabase! // only used under RequireAuth

export type ProofRow = {
  id: string
  conversation_id: string
  status: 'new' | 'in_review' | 'verified' | 'rejected'
  amount: number | null
  paid_date: string | null
  reference: string | null
  ocr: { amount?: number | null; date?: string | null; reference?: string | null; confidence?: string; error?: string; at?: string } | null
  created_at: string
  claimed_by: string | null
  claimed_at: string | null
  claimed_name: string | null
  handled_at: string | null
  reject_reason: string | null
  phone: string
  wa_name: string | null
  customer_id: string | null
  account: string | null
  customer_name: string | null
  mime: string | null
  filename: string | null
  storage_path: string
  dup_of: string | null
  unknown_sender: boolean
  differs: boolean
}

export const REJECT_REASONS = ['Amount does not match', 'Slip unreadable', 'Wrong account or reference', 'Duplicate slip', 'Not a payment proof']
export const TREATMENTS = [
  ['credit', 'Keep as credit on account'],
  ['apply', 'Apply to another invoice later'],
  ['refund', 'Flag for refund'],
] as const
export type Treatment = (typeof TREATMENTS)[number][0]

const LOCK_MS = 30 * 60e3
export const lockedByOther = (p: ProofRow, me: string | undefined) =>
  !!p.claimed_by && p.claimed_by !== me && !!p.claimed_at && Date.now() - Date.parse(p.claimed_at) < LOCK_MS

export const proofLabel = (p: ProofRow) => p.customer_name ?? p.wa_name ?? p.phone
export const isPdf = (p: ProofRow) => p.mime === 'application/pdf'

export function useProofQueue() {
  const r = useLive<{ rows: ProofRow[]; doneToday: number }>(['proofs'], undefined, async () => {
    const open = await db.from('proof_queue').select('*').in('status', ['new', 'in_review']).order('created_at', { ascending: true })
    if (open.error) throw open.error
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0)
    const done = await db.from('proof_queue').select('id', { count: 'exact', head: true })
      .in('status', ['verified', 'rejected']).gte('handled_at', midnight.toISOString())
    if (done.error) throw done.error
    return { rows: open.data as ProofRow[], doneToday: done.count ?? 0 }
  }, 'proof-queue')
  return { rows: r.data?.rows ?? [], doneToday: r.data?.doneToday ?? 0, loading: r.loading, error: r.error }
}

export function useProofDetail(id: string | undefined) {
  const r = useLive<{ proof: ProofRow | null; lastInboundAt: string | null; dup: ProofRow | null }>(['proofs'], undefined, async () => {
    if (!id) return { proof: null, lastInboundAt: null, dup: null }
    const p = await db.from('proof_queue').select('*').eq('id', id).maybeSingle()
    if (p.error) throw p.error
    if (!p.data) return { proof: null, lastInboundAt: null, dup: null }
    const proof = p.data as ProofRow
    const c = await db.from('conversations').select('last_inbound_at').eq('id', proof.conversation_id).maybeSingle()
    const d = proof.dup_of ? await db.from('proof_queue').select('*').eq('id', proof.dup_of).maybeSingle() : null
    return { proof, lastInboundAt: (c.data?.last_inbound_at as string | null) ?? null, dup: (d?.data as ProofRow | null) ?? null }
  }, 'proof-' + id)
  return { ...(r.data ?? { proof: null, lastInboundAt: null, dup: null }), loading: r.loading, error: r.error }
}

// Open (not fully paid) invoices of one customer.
export function useOpenInvoices(customerId: string | null) {
  const [rows, setRows] = useState<InvoiceRow[]>([])
  const [loading, setLoading] = useState(false)
  useEffect(() => {
    if (!customerId) { setRows([]); return }
    let live = true
    setLoading(true)
    db.from('m3_invoice_status').select('id,invoice_no,due_date,total,status,verified_amount')
      .eq('customer_id', customerId).neq('status', 'verified').order('due_date', { ascending: true })
      .then(({ data }) => { if (live) { setRows((data as InvoiceRow[]) ?? []); setLoading(false) } })
    return () => { live = false }
  }, [customerId])
  return { rows, loading }
}

export function useSignedUrl(path: string | undefined) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!path) return
    let live = true
    db.storage.from('wa-media').createSignedUrl(path, 600).then(({ data }) => { if (live) setUrl(data?.signedUrl ?? null) })
    return () => { live = false }
  }, [path])
  return url
}

async function rpc(fn: string, args: Record<string, unknown>): Promise<string | null> {
  const { error } = await db.rpc(fn, args)
  return error ? error.message : null
}
export const claimProof = (id: string) => rpc('claim_proof', { p_id: id })
export const releaseProof = (id: string) => rpc('release_proof', { p_id: id })
export const saveProofFields = (id: string, amount: number | null, date: string | null, reference: string) =>
  rpc('save_proof_fields', { p_id: id, p_amount: amount, p_date: date || null, p_ref: reference })
export const verifyProof = (id: string, allocs: { invoice_id: string; amount: number }[], treatment: Treatment | null) =>
  rpc('verify_proof', { p_id: id, p_allocs: allocs, p_treatment: treatment })
export const rejectProof = (id: string, reason: string, messageId: string | null) =>
  rpc('reject_proof', { p_id: id, p_reason: reason, p_message: messageId })

export const reopenProof = (id: string, reason: string) => rpc('reopen_proof', { p_id: id, p_reason: reason })

// Oldest open proof nobody else is reviewing, or null when the queue is empty.
export async function nextProofId(excludeId: string, me: string | undefined): Promise<string | null> {
  const { data } = await db.from('proof_queue').select('*').in('status', ['new', 'in_review']).neq('id', excludeId)
    .order('created_at', { ascending: true }).limit(20)
  return ((data as ProofRow[] | null) ?? []).find((p) => !lockedByOther(p, me))?.id ?? null
}

export async function rerunOcr(id: string): Promise<string | null> {
  const { data, error } = await db.functions.invoke('ocr-proof', { body: { proof_id: id } })
  if (error) return error.message
  return data?.ocr?.error ?? null
}
