import { Navigate, Route, Routes } from 'react-router-dom'
import RequireAuth from './auth/RequireAuth'
import Login from './pages/Login'
import Inbox from './pages/Inbox'
import Search from './pages/Search'
import ProofQueue from './pages/ProofQueue'
import ProofReview from './pages/ProofReview'
import Customer from './pages/Customer'
import Customers from './pages/Customers'
import AdminM3 from './pages/AdminM3'
import LinkAccount from './pages/LinkAccount'
import AdminHealth from './pages/AdminHealth'
import AdminRetention from './pages/AdminRetention'
import AdminUsers from './pages/AdminUsers'
import AdminTemplates from './pages/AdminTemplates'
import AdminAudit from './pages/AdminAudit'

export default function App() {
  return (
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
  )
}
