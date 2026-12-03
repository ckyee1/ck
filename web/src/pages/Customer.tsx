import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AppShell from '../components/AppShell'
import { useCustomer, useInvoices } from '../hooks'

const cols = '1.4fr 1fr 1fr 1.2fr'
const rm = (n: number) => 'RM ' + n.toLocaleString('en-MY', { minimumFractionDigits: 2 })
const badge = { Unpaid: 'hx-badge--pend', Matched: 'hx-badge--dark', Verified: 'hx-badge--won' } as const
type F = 'All' | 'Unpaid' | 'Matched' | 'Verified'

export default function Customer() {
  const { id } = useParams()
  const c = useCustomer(id)
  const invoices = useInvoices(id)
  const [f, setF] = useState<F>('All')
  const [sel, setSel] = useState('INV-2026-01215')
  const shown = invoices.filter((i) => f === 'All' || i.status === f)
  const cur = invoices.find((i) => i.id === sel) ?? invoices[0]
  const stale = c.syncAgeHours >= 6
  const count = (s: F) => (s === 'All' ? c.counts.all : c.counts[s.toLowerCase() as 'unpaid' | 'matched' | 'verified'])

  return (
    <AppShell>
      <div className="hx-rowf" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div className="hx-rowf" style={{ gap: 16 }}>
          <span className="hx-avatar" style={{ width: 64, height: 64, fontSize: 20 }} aria-hidden="true">{c.initials}</span>
          <div>
            <h1 className="hx-h1">{c.name}</h1>
            <span className="hx-cap">Account {c.account} · {c.phone} · {c.linked} · <Link to="/link/c2" style={{ color: 'var(--green-text)', fontWeight: 700 }}>Change link</Link></span>
          </div>
        </div>
        <Link className="hx-btn hx-btn--primary" to="/inbox/c1">Open conversation</Link>
      </div>

      <div className="hx-rowf" style={{ gap: 16 }}>
        <div className="hx-stat hx-stat--amber"><div className="hx-stat__n">{c.counts.unpaid}</div><div className="hx-stat__l">Unpaid invoices</div></div>
        <div className="hx-stat hx-stat--cream"><div className="hx-stat__n">{c.counts.matched}</div><div className="hx-stat__l">Matched, not verified</div></div>
        <div className="hx-stat hx-stat--green"><div className="hx-stat__n">{c.counts.verified}</div><div className="hx-stat__l">Verified</div></div>
        {stale && <div className="hx-banner hx-banner--err" style={{ flex: '1 1 300px' }} role="alert">M3 sync is {c.syncAgeHours} h old. Last success {c.lastSync}. Amounts may be stale.</div>}
      </div>

      <div className="hx-split">
        <section className="hx-col hx-scroll" style={{ flex: '1.6 1 600px', gap: 8 }} aria-label="Invoices">
          <div className="hx-rowf" style={{ justifyContent: 'space-between' }}><h2 className="hx-h3">M3 invoices</h2><span className="hx-cap">Last synced {c.lastSync}</span></div>
          <div className="hx-rowf">
            {(['All', 'Unpaid', 'Matched', 'Verified'] as F[]).map((s) => (
              <button key={s} className={'hx-chip' + (f === s ? ' hx-chip--on' : '')} onClick={() => setF(s)}>{s} · {count(s)}</button>
            ))}
          </div>
          <div className="hx-tr hx-tr--head" style={{ ['--cols' as string]: cols }}><span>Invoice</span><span>Due</span><span>Total</span><span>Status</span></div>
          {shown.map((i) => (
            <button key={i.id} onClick={() => setSel(i.id)} className={'hx-tr' + (i.id === cur.id ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: cols, textAlign: 'left', cursor: 'pointer', width: '100%' }} aria-pressed={i.id === cur.id}>
              <strong>{i.id}</strong><span>{i.due}</span><span>{rm(i.total)}</span>
              <span className={'hx-badge ' + badge[i.status]} style={{ justifySelf: 'start' }}>{i.status}</span>
            </button>
          ))}
        </section>

        <aside className="hx-panel" style={{ flex: '1 1 340px', minWidth: 300 }} aria-label="Invoice detail">
          <h2 className="hx-h3" style={{ color: 'var(--on-panel)' }}>{cur.id}</h2>
          <span className="hx-cap">{rm(cur.total)} · Due {cur.due} · {cur.status}</span>
          <div className="hx-card hx-card--cream" style={{ boxShadow: 'none', borderRadius: 16 }}>
            <span className="hx-lbl">Payment slip.pdf</span>
            <span className="hx-cap">Proof of RM 12,480.00 split across 2 invoices · Today 10:42</span>
            <Link to="/proofs/p1" className="hx-lbl" style={{ color: 'var(--green-text)' }}>Open proof</Link>
          </div>
          <div className="hx-card hx-card--cream" style={{ boxShadow: 'none', borderRadius: 16 }}>
            <span className="hx-lbl">Conversation</span>
            <span className="hx-cap">3 messages about this invoice</span>
            <Link to="/inbox/c1" className="hx-lbl" style={{ color: 'var(--green-text)' }}>Open conversation</Link>
          </div>
          <div className="hx-step"><span className="hx-step__n hx-step__n--done" aria-hidden="true">1</span><span className="hx-cap">14 Nov · Linked to Teratai Foods by Yusof</span></div>
          <div className="hx-step"><span className="hx-step__n" aria-hidden="true">2</span><span className="hx-cap">Today · Link kept in history if changed</span></div>
        </aside>
      </div>
    </AppShell>
  )
}
