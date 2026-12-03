// Data seam: every screen reads data through these hooks.
// Inbox/thread/search (./inbox), reply/assignment/templates (./actions) and customers/invoices/import (./m3) are real.
// The rest are still mock and get swapped in Phase 6-7.
import {
  auditRows, invoices, migrationSteps, proofs, rejectReasons, rejectTemplates,
} from '../mocks/data'

export * from './inbox'
export * from './actions'
export * from './m3'

export const useProofs = () => proofs
export const useProof = (id: string | undefined) => proofs.find((p) => p.id === id) ?? proofs[0]
export const useMockInvoices = (_customerId: string | undefined) => invoices // ProofReview only, until Phase 6
export const useRejectOptions = () => ({ reasons: rejectReasons, templates: rejectTemplates })
export const useAuditLog = () => auditRows
export const useMigrationSteps = () => migrationSteps
