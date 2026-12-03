import { useState } from 'react'
import AdminLayout from '../components/AdminLayout'
import { AUDIT_AREAS, auditText, fmtStamp, useAudit } from '../hooks'

const cols = '150px 1fr 1.4fr 1.6fr'

export default function AdminAudit() {
  const [f, setF] = useState({ actor: '', entity: '', from: '', to: '' })
  const { data, error } = useAudit(f)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }))

  return (
    <AdminLayout>
      <div className="hx-col" style={{ flex: '1 1 760px', gap: 16 }}>
        <div className="hx-rowf" style={{ justifyContent: 'space-between' }}><h1 className="hx-h1">Audit log</h1><span className="hx-cap">Read-only. Entries cannot be edited or deleted.</span></div>
        {error && <div className="hx-banner hx-banner--err" role="alert">{error}</div>}
        <div className="hx-rowf">
          <div className="hx-field" style={{ width: 200 }}><label htmlFor="u" className="hx-cap">User</label>
            <select id="u" className="hx-input" value={f.actor} onChange={set('actor')}><option value="">All users</option>{(data?.users ?? []).map((u) => <option key={u.user_id} value={u.user_id}>{u.name}</option>)}</select></div>
          <div className="hx-field" style={{ width: 200 }}><label htmlFor="a" className="hx-cap">Area</label>
            <select id="a" className="hx-input" value={f.entity} onChange={set('entity')}><option value="">All areas</option>{AUDIT_AREAS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
          <div className="hx-field" style={{ width: 170 }}><label htmlFor="df" className="hx-cap">From</label><input id="df" type="date" className="hx-input" value={f.from} onChange={set('from')} /></div>
          <div className="hx-field" style={{ width: 170 }}><label htmlFor="dt" className="hx-cap">To</label><input id="dt" type="date" className="hx-input" value={f.to} onChange={set('to')} /></div>
        </div>
        <section className="hx-col hx-scroll" style={{ gap: 8 }} aria-label="Audit log">
          <div className="hx-tr hx-tr--head" style={{ ['--cols' as string]: cols }}><span>Time</span><span>User</span><span>Action</span><span>Target</span></div>
          {(data?.rows ?? []).map((r) => {
            const t = auditText(r)
            return (
              <div key={r.id} className="hx-tr" style={{ ['--cols' as string]: cols }}>
                <span>{fmtStamp(r.at)}</span><span>{(r.actor && data?.names.get(r.actor)) || 'System'}</span><strong>{t.action}</strong><span>{t.target}</span>
              </div>
            )
          })}
          {data?.rows.length === 0 && <span className="hx-cap" role="status">No entries match.</span>}
        </section>
        <span className="hx-cap">Showing the latest {data?.rows.length ?? 0} matching entries (limit 300).</span>
      </div>
    </AdminLayout>
  )
}
