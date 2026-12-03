import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import AppShell from '../components/AppShell'
import { useAccounts } from '../hooks'

const cols = '28px 1.6fr 1fr 1fr'

export default function LinkAccount() {
  const accounts = useAccounts()
  const [sel, setSel] = useState(accounts[0].id)
  const [q, setQ] = useState('Teratai')
  const nav = useNavigate()
  const shown = accounts.filter((a) => (a.name + a.sub).toLowerCase().includes(q.toLowerCase()))
  const cur = accounts.find((a) => a.id === sel)

  return (
    <AppShell>
      <div className="hx-rowf"><Link className="hx-btn hx-btn--ghost" to="/inbox/c2">Back to conversation</Link><h1 className="hx-h2">Link to account</h1></div>
      <div className="hx-split">
        <section className="hx-card" style={{ flex: '0 1 380px', minWidth: 300 }} aria-label="Contact">
          <h2 className="hx-h3">Contact</h2>
          <div className="hx-rowf"><span className="hx-avatar" aria-hidden="true">+6</span><div><strong>+60 12-345 6789</strong><br /><span className="hx-cap">Not linked to an account</span></div></div>
          <div className="hx-card hx-card--cream" style={{ boxShadow: 'none', borderRadius: 16 }}>
            <span className="hx-cap">Last message · Today 10:31</span>
            <span className="hx-lbl" style={{ fontWeight: 500 }}>Boleh check invoice? Ini dari Teratai Foods.</span>
          </div>
          <span className="hx-cap">1 payment proof waiting. It continues once the contact is linked.</span>
        </section>

        <section className="hx-col" style={{ flex: '1 1 560px' }} aria-label="Find account">
          <div className="hx-card">
            <h2 className="hx-h3">Search M3 customers</h2>
            <div className="hx-field"><label htmlFor="s">Name, account number or phone</label><input id="s" className="hx-input" value={q} onChange={(e) => setQ(e.target.value)} /></div>
            {shown.length > 1 && <div className="hx-banner" role="status">This number matches {shown.length} accounts. Pick the right one.</div>}
            <div className="hx-col" style={{ gap: 8 }} role="radiogroup" aria-label="Accounts">
              {shown.map((a) => (
                <button key={a.id} role="radio" aria-checked={a.id === sel} onClick={() => setSel(a.id)} className={'hx-tr' + (a.id === sel ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: cols, textAlign: 'left', cursor: 'pointer', width: '100%' }}>
                  <span className="hx-dot" style={a.id === sel ? { background: 'var(--ink)' } : undefined} />
                  <span><strong>{a.name}</strong><br /><span className="hx-cap">{a.sub}</span></span>
                  <span>{a.unpaid}</span>
                  <span className={a.match === 'Name match' ? 'hx-muted' : undefined}>{a.match}</span>
                </button>
              ))}
            </div>
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
              <span className="hx-cap">Wrong link? You can change it later. Every change is kept in history.</span>
              <div className="hx-rowf">
                <Link className="hx-btn hx-btn--ghost" to="/inbox/c2">Leave unlinked</Link>
                <button className="hx-btn hx-btn--primary" disabled={!cur} onClick={() => nav('/customers/' + sel)}>Link to {cur?.name.split(' ').slice(0, 2).join(' ') ?? '…'}</button>
              </div>
            </div>
          </div>
          {shown.length === 0 && (
            <div className="hx-card" style={{ border: '2px dashed var(--border-strong)', boxShadow: 'none' }} role="status">
              <h3 className="hx-h3">No match found</h3>
              <span className="hx-cap">The agent sees "not found" and can leave the contact unlinked.</span>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  )
}
