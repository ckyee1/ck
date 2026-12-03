// Data seam: every screen reads data through these hooks.
// Inbox/thread/search (./inbox) and reply/assignment/templates (./actions) are real.
// The rest are still mock and get swapped in Phase 5-7.
import {
  accounts, auditRows, customer, invoices, migrationSteps, proofs,
  rejectReasons, rejectTemplates,
} from '../mocks/data'

export * from './inbox'
export * from './actions'

export const useProofs = () => proofs
export const useProof = (id: string | undefined) => proofs.find((p) => p.id === id) ?? proofs[0]
export const useCustomer = (_id: string | undefined) => customer
export const useInvoices = (_customerId: string | undefined) => invoices
export const useAccounts = () => accounts
export const useRejectOptions = () => ({ reasons: rejectReasons, templates: rejectTemplates })
export const useAuditLog = () => auditRows
export const useMigrationSteps = () => migrationSteps
