import { useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell'
import { useProofs } from '../hooks'

const cols = '72px minmax(200px,2fr) 1fr 1fr 1.2fr 1fr 100px'
type F = 'all' | 'mine' | 'unknown' | 'duplicate' | 'differs'

export default function ProofQueue() {
  const proofs = useProofs()
  const [f, setF] = useState<F>('all')
  const [q, setQ] = useState('')
  const test: Record<F, (p: (typeof proofs)[number]) => boolean> = {
    all: () => true,
    mine: (p) => p.assigned === 'You',
    unknown: (p) => p.flagKey === 'unknown',
    duplicate: (p) => p.flagKey === 'duplicate',
    differs: (p) => p.flagKey === 'differs',
  }
  const chips: [F, string][] = [['all', 'All'], ['mine', 'Mine'], ['unknown', 'Unknown sender'], ['duplicate', 'Possible duplicate'], ['differs', 'Amount differs']]
  const shown = proofs.filter(test[f]).filter((p) => (p.name + p.phone).toLowerCase().includes(q.toLowerCase()))

  return (
    <AppShell>
      <div className="hx-rowf" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div><h1 className="hx-h1">Proof queue</h1><span className="hx-cap">Every proof ends as Verified or Rejected.</span></div>
        <div className="hx-rowf" style={{ gap: 16 }}>
          <div className="hx-stat hx-stat--green"><div className="hx-stat__n">23</div><div className="hx-stat__l">Waiting</div></div>
          <div className="hx-stat hx-stat--amber"><div className="hx-stat__n">4</div><div className="hx-stat__l">Needs a decision</div></div>
          <div className="hx-stat hx-stat--cream"><div className="hx-stat__n">61</div><div className="hx-stat__l">Done today</div></div>
        </div>
      </div>

      <div className="hx-rowf">
        {chips.map(([k, l]) => (
          <button key={k} className={'hx-chip' + (f === k ? ' hx-chip--on' : '')} onClick={() => setF(k)}>
            {l} · {proofs.filter(test[k]).length}
          </button>
        ))}
        <div style={{ flex: '1 1 200px' }} />
        <div className="hx-field" style={{ width: 260 }}>
          <label htmlFor="q" className="hx-cap">Search customer</label>
          <input id="q" className="hx-input" placeholder="Name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      <section className="hx-col hx-scroll" style={{ gap: 8 }} aria-label="Unprocessed proofs">
        <div className="hx-tr hx-tr--head" style={{ ['--cols' as string]: cols }}>
          <span>Slip</span><span>Customer</span><span>OCR amount</span><span>Received</span><span>Flags</span><span>Assigned</span><span></span>
        </div>
        {shown.map((p, i) => (
          <Link key={p.id} to={`/proofs/${p.id}`} className={'hx-tr' + (i === 0 ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: cols }}>
            <span className="hx-lbl">{p.type}</span>
            <span><strong>{p.name}</strong><br /><span className="hx-cap">{p.phone}</span></span>
            <span><strong>{p.amount}</strong></span>
            <span>{p.received}</span>
            <span className={'hx-badge ' + p.flag.cls}>{p.flag.label}</span>
            <span>{p.assigned}</span>
            <span className={'hx-btn ' + (i === 0 ? 'hx-btn--primary' : 'hx-btn--ghost')} style={{ justifyContent: 'center' }}>Open</span>
          </Link>
        ))}
        {shown.length === 0 && <span className="hx-cap">No proofs match.</span>}
      </section>
      <div className="hx-cap">Showing {shown.length} of 23 · Oldest first</div>
    </AppShell>
  )
}
