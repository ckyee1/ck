import AdminLayout from '../components/AdminLayout'

export default function AdminPlaceholder({ title }: { title: string }) {
  return (
    <AdminLayout>
      <div className="hx-col" style={{ flex: '1 1 640px' }}>
        <h1 className="hx-h1">{title}</h1>
        <div className="hx-card"><span className="hx-cap">Not designed yet. Built in Phase 7.</span></div>
      </div>
    </AdminLayout>
  )
}
