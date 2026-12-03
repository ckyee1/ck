// Data seam: every screen reads data through these hooks.
// Inbox/thread/search (./inbox), reply/assignment/templates (./actions), customers/invoices/import (./m3) and
// proofs (./proofs) are real. Only the admin audit and migration views below are still mock (Phase 7).
import { auditRows, migrationSteps } from '../mocks/data'

export * from './inbox'
export * from './actions'
export * from './m3'
export * from './proofs'

export const useAuditLog = () => auditRows
export const useMigrationSteps = () => migrationSteps
