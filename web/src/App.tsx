import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import RequireAuth from './auth/RequireAuth'
import Login from './pages/Login'
// Pages load on demand so the first screen downloads only what it needs.
const Inbox = lazy(() => import('./pages/Inbox'))
const Search = lazy(() => import('./pages/Search'))
const ProofQueue = lazy(() => import('./pages/ProofQueue'))
const ProofReview = lazy(() => import('./pages/ProofReview'))
const Customer = lazy(() => import('./pages/Customer'))
const Customers = lazy(() => import('./pages/Customers'))
const AdminM3 = lazy(() => import('./pages/AdminM3'))
const LinkAccount = lazy(() => import('./pages/LinkAccount'))
const AdminHealth = lazy(() => import('./pages/AdminHealth'))
const AdminRetention = lazy(() => import('./pages/AdminRetention'))
const AdminUsers = lazy(() => import('./pages/AdminUsers'))
const AdminTemplates = lazy(() => import('./pages/AdminTemplates'))
const AdminAudit = lazy(() => import('./pages/AdminAudit'))

export default function App() {
  return (
    <Suspense fallback={<p style={{ padding: 24 }}>Loading…</p>}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route element={<RequireAuth />}>
          <Route path="/" element={<Navigate to="/inbox" replace />} />
          <Route path="/inbox" element={<Inbox />} />
          <Route path="/inbox/:convId" element={<Inbox />} />
          <Route path="/search" element={<Search />} />
          <Route path="/proofs" element={<ProofQueue />} />
          <Route path="/proofs/:id" element={<ProofReview />} />
          <Route path="/proofs/:id/reject" element={<ProofReview />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/:id" element={<Customer />} />
          <Route path="/link/:contactId" element={<LinkAccount />} />
        </Route>
        <Route element={<RequireAuth role="admin" />}>
          <Route path="/admin" element={<Navigate to="/admin/health" replace />} />
          <Route path="/admin/m3" element={<AdminM3 />} />
          <Route path="/admin/health" element={<AdminHealth />} />
          <Route path="/admin/migration" element={<AdminHealth />} />
          <Route path="/admin/retention" element={<AdminRetention />} />
          <Route path="/admin/audit" element={<AdminAudit />} />
          <Route path="/admin/users" element={<AdminUsers />} />
          <Route path="/admin/templates" element={<AdminTemplates />} />
        </Route>
        <Route path="*" element={<Navigate to="/inbox" replace />} />
      </Routes>
    </Suspense>
  )
}
