import { useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell'
import { useAuth } from '../auth/AuthContext'
import { fmtWhen, isPdf, lockedByOther, proofLabel, rm, useProofQueue, type ProofRow } from '../hooks'

const cols = '72px minmax(200px,2fr) 1fr 1fr 1.2fr 1fr 100px'
type F = 'all' | 'mine' | 'unknown' | 'duplicate' | 'differs'

const test = (me: string | undefined): Record<F, (p: ProofRow) => boolean> => ({
  all: () => true,
  mine: (p) => p.claimed_by === me,
  unknown: (p) => p.unknown_sender,
  duplicate: (p) => !!p.dup_of,
  differs: (p) => p.differs,
})
const chips: [F, string][] = [['all', 'All'], ['mine', 'Mine'], ['unknown', 'Unknown sender'], ['duplicate', 'Possible duplicate'], ['differs', 'Amount differs']]

function flag(p: ProofRow): [string, string] {
  if (p.dup_of) return ['Possible duplicate', 'hx-badge--pend']
  if (p.unknown_sender) return ['Unknown sender', 'hx-badge--pend']
  if (p.ocr?.error) return ['OCR failed', 'hx-badge--plain']
  if (p.differs) return ['Amount differs', 'hx-badge--pend']
  if (p.ocr?.confidence === 'low') return ['OCR low confidence', 'hx-badge--plain']
  if (p.ocr) return ['OCR ready', 'hx-badge--dark']
  return ['Reading slip…', 'hx-badge--plain']
}

export default function ProofQueue() {
  const { profile } = useAuth()
  const { rows, doneToday, loading, error } = useProofQueue()
  const [f, setF] = useState<F>('all')
  const [q, setQ] = useState('')
  const t = test(profile?.user_id)
  const shown = rows.filter(t[f]).filter((p) => (proofLabel(p) + p.phone).toLowerCase().includes(q.toLowerCase()))
  const needs = rows.filter((p) => p.dup_of || p.unknown_sender || p.differs).length

  return (
    <AppShell>
      <div className="hx-rowf" style={{ justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <div><h1 className="hx-h1">Proof queue</h1><span className="hx-cap">Every proof ends as Verified or Rejected.</span></div>
        <div className="hx-rowf" style={{ gap: 16 }}>
          <div className="hx-stat hx-stat--green"><div className="hx-stat__n">{rows.length}</div><div className="hx-stat__l">Waiting</div></div>
          <div className="hx-stat hx-stat--amber"><div className="hx-stat__n">{needs}</div><div className="hx-stat__l">Needs a decision</div></div>
          <div className="hx-stat hx-stat--cream"><div className="hx-stat__n">{doneToday}</div><div className="hx-stat__l">Done today</div></div>
        </div>
      </div>
      {error && <div className="hx-banner hx-banner--err" role="alert">Could not load the queue: {error}</div>}

      <div className="hx-rowf">
        {chips.map(([k, l]) => (
          <button key={k} className={'hx-chip' + (f === k ? ' hx-chip--on' : '')} onClick={() => setF(k)}>
            {l} · {rows.filter(t[k]).length}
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
          <span>Slip</span><span>Customer</span><span>OCR amount</span><span>Received</span><span>Flags</span><span>Reviewing</span><span></span>
        </div>
        {shown.map((p, i) => {
          const [label, cls] = flag(p)
          const other = lockedByOther(p, profile?.user_id)
          return (
            <Link key={p.id} to={`/proofs/${p.id}`} className={'hx-tr' + (i === 0 ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: cols }}>
              <span className="hx-lbl">{isPdf(p) ? 'PDF' : 'IMG'}</span>
              <span><strong>{proofLabel(p)}</strong><br /><span className="hx-cap">{p.customer_id ? p.phone : 'Not linked to an account'}</span></span>
              <span><strong>{p.amount != null ? rm(p.amount) : '—'}</strong></span>
              <span>{fmtWhen(p.created_at)}</span>
              <span className={'hx-badge ' + cls}>{label}</span>
              <span>{p.claimed_by === profile?.user_id ? 'You' : other ? p.claimed_name ?? 'Someone' : 'Finance queue'}</span>
              <span className={'hx-btn ' + (i === 0 ? 'hx-btn--primary' : 'hx-btn--ghost')} style={{ justifyContent: 'center' }}>Open</span>
            </Link>
          )
        })}
        {!loading && shown.length === 0 && <span className="hx-cap" role="status">{rows.length ? 'No proofs match.' : 'Queue is empty. New slips appear here when customers send them.'}</span>}
      </section>
      <div className="hx-cap">Showing {shown.length} of {rows.length} · Oldest first</div>
    </AppShell>
  )
}
