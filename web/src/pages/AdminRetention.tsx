import AdminLayout from '../components/AdminLayout'
import { useAuditLog } from '../hooks'

const cols = '150px 1fr 1.4fr 1.6fr'

export default function AdminRetention() {
  const rows = useAuditLog()
  return (
    <AdminLayout>
      <div className="hx-col" style={{ flex: '1 1 760px', gap: 24 }}>
        <h1 className="hx-h1">Retention and audit</h1>

        <section className="hx-card" aria-label="Retention period">
          <h2 className="hx-h3">Retention period</h2>
          <div className="hx-split" style={{ gap: 16, alignItems: 'flex-end' }}>
            <div className="hx-field" style={{ flex: '0 1 200px' }}><label htmlFor="n">Keep history for (years)</label><input id="n" className="hx-input" placeholder="N not decided" /></div>
            <span className="hx-cap" style={{ flex: '1 1 300px' }}>Period not set yet. Nothing is purged until an admin sets it and confirms.</span>
          </div>
          <div className="hx-split" style={{ gap: 16 }}>
            <div className="hx-stat hx-stat--cream" style={{ flex: '1 1 200px' }}><div className="hx-stat__n">0</div><div className="hx-stat__l">Messages due for purge</div></div>
            <div className="hx-stat" style={{ flex: '1 1 200px', border: '1px solid var(--border)' }}><div className="hx-stat__n">0</div><div className="hx-stat__l">Files due for purge</div></div>
            <div className="hx-card" style={{ flex: '2 1 320px', boxShadow: 'none' }}><span className="hx-lbl">Next purge run</span><span className="hx-cap">Scheduled job · Not scheduled</span><span className="hx-cap">Purge log is empty.</span></div>
          </div>
          <div className="hx-banner hx-banner--err" role="note">Purge deletes data and cannot be undone. You must confirm in full, and the action is logged.</div>
        </section>

        <section className="hx-col hx-scroll" style={{ gap: 8 }} aria-label="Audit log">
          <div className="hx-rowf" style={{ justifyContent: 'space-between' }}><h2 className="hx-h3">Audit log</h2><span className="hx-cap">Read-only. Entries cannot be edited or deleted.</span></div>
          <div className="hx-rowf">
            <div className="hx-field" style={{ width: 200 }}><label htmlFor="u" className="hx-cap">User</label><select id="u" className="hx-input"><option>All users</option></select></div>
            <div className="hx-field" style={{ width: 200 }}><label htmlFor="a" className="hx-cap">Action</label><select id="a" className="hx-input"><option>All actions</option></select></div>
            <div className="hx-field" style={{ width: 200 }}><label htmlFor="d" className="hx-cap">Date</label><input id="d" className="hx-input" defaultValue="Last 7 days" /></div>
          </div>
          <div className="hx-tr hx-tr--head" style={{ ['--cols' as string]: cols }}><span>Time</span><span>User</span><span>Action</span><span>Target</span></div>
          {rows.map((r) => (
            <div key={r.time + r.action} className="hx-tr" style={{ ['--cols' as string]: cols }}>
              <span>{r.time}</span><span>{r.user}</span><strong>{r.action}</strong><span>{r.target}</span>
            </div>
          ))}
        </section>
      </div>
    </AdminLayout>
  )
}
