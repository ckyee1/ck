import AdminLayout from '../components/AdminLayout'
import { useMigrationSteps } from '../hooks'

export default function AdminHealth() {
  const steps = useMigrationSteps()
  const done = steps.filter((s) => s.state === 'done').length
  return (
    <AdminLayout>
      <div className="hx-col" style={{ flex: '1 1 640px', gap: 24 }}>
        <h1 className="hx-h1">System health</h1>
        <div className="hx-banner hx-banner--err" role="alert">WhatsApp webhook is down since 09:12. Messages queue at Meta and arrive when it recovers.</div>
        <div className="hx-split" style={{ gap: 16 }}>
          <div className="hx-card" style={{ flex: '1 1 260px' }}><span className="hx-lbl">WhatsApp connection</span><span className="hx-bad">Down</span><span className="hx-cap">Last message received 09:11</span></div>
          <div className="hx-card" style={{ flex: '1 1 260px' }}><span className="hx-lbl">M3 sync</span><span className="hx-ok">Healthy</span><span className="hx-cap">Last sync 02 Dec 09:30</span></div>
          <div className="hx-card" style={{ flex: '1 1 260px' }}><span className="hx-lbl">OCR</span><span className="hx-ok">Healthy</span><span className="hx-cap">Median 4 s per proof</span></div>
        </div>
        <div className="hx-split" style={{ gap: 16 }}>
          <div className="hx-card" style={{ flex: '1 1 260px' }}><span className="hx-lbl">Backup</span><span className="hx-badge hx-badge--pend" style={{ alignSelf: 'flex-start' }}>Warning</span><span className="hx-cap">Last good backup 01 Dec 02:00. Last run failed.</span></div>
          <div className="hx-card" style={{ flex: '2 1 400px' }}>
            <span className="hx-lbl">File storage</span>
            <div className="hx-bar" role="img" aria-label="62 percent used"><i style={{ width: '62%' }} /></div>
            <span className="hx-cap">310 GB of 500 GB · Grows about 4 GB a week</span>
          </div>
        </div>
      </div>

      <aside className="hx-panel" style={{ flex: '0 1 400px', minWidth: 300 }} aria-label="Number migration">
        <h2 className="hx-h3" style={{ color: 'var(--on-panel)' }}>Number migration</h2>
        <span className="hx-cap">One-time. Status: in progress, {done} of {steps.length} done.</span>
        <div className="hx-banner">After migration the WhatsApp Business app can no longer use this number.</div>
        {steps.map((s) => (
          <div key={s.n} className="hx-step">
            <span className={'hx-step__n' + (s.state === 'done' ? ' hx-step__n--done' : s.state === 'warn' ? ' hx-step__n--warn' : '')} aria-hidden="true" style={s.state === 'todo' ? { border: '1px solid var(--border-strong)' } : undefined}>{s.n}</span>
            <div><strong>{s.title}</strong><br /><span className="hx-cap">{s.note}</span></div>
          </div>
        ))}
      </aside>
    </AdminLayout>
  )
}
