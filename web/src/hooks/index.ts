// Data seam: every screen reads/writes through these hooks.
// Phase 3+ swaps the mock bodies for Supabase queries; signatures stay.
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  accounts, auditRows, conversations, customer, invoices, migrationSteps, proofs,
  rejectReasons, rejectTemplates, searchHits, templates, threads,
  type Msg,
} from '../mocks/data'

export const useConversations = () => conversations
export const useTemplates = () => templates
export const useSearchHits = () => searchHits
export const useProofs = () => proofs
export const useProof = (id: string | undefined) => proofs.find((p) => p.id === id) ?? proofs[0]
export const useCustomer = (_id: string | undefined) => customer
export const useInvoices = (_customerId: string | undefined) => invoices
export const useAccounts = () => accounts
export const useRejectOptions = () => ({ reasons: rejectReasons, templates: rejectTemplates })
export const useAuditLog = () => auditRows
export const useMigrationSteps = () => migrationSteps

const hhmm = () => {
  const d = new Date()
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
}

export function useThread(convId: string) {
  const [messages, setMessages] = useState<Msg[]>(threads[convId] ?? [])
  const nextId = useRef(100)
  const timers = useRef<number[]>([])
  useEffect(() => {
    setMessages(threads[convId] ?? [])
  }, [convId])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])

  const setStatus = useCallback((id: number, status: Msg['status']) => {
    setMessages((ms) => ms.map((m) => (m.id === id ? { ...m, status } : m)))
  }, [])
  const deliver = useCallback((id: number) => {
    timers.current.push(window.setTimeout(() => setStatus(id, 'sent'), 900))
    timers.current.push(window.setTimeout(() => setStatus(id, 'read'), 3500))
  }, [setStatus])
  const send = useCallback((text: string, extra?: string) => {
    const id = nextId.current++
    setMessages((ms) => [...ms, { id, dir: 'out', kind: 'text', text, time: hhmm(), status: 'sending', extra }])
    deliver(id)
  }, [deliver])
  const retry = useCallback((id: number) => {
    setStatus(id, 'sending')
    deliver(id)
  }, [deliver, setStatus])
  return { messages, send, retry }
}
