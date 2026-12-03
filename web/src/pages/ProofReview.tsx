import { useState } from 'react'
import { Link, useMatch, useNavigate, useParams } from 'react-router-dom'
import AppShell from '../components/AppShell'
import RejectDialog from '../components/RejectDialog'
import { useMockInvoices, useProof } from '../hooks'

const cols = '28px 1.4fr 1fr 1fr 1fr'
const rm = (n: number) => 'RM ' + n.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const PROOF_AMOUNT = 12480

export default function ProofReview() {
  const { id } = useParams()
  const rejecting = !!useMatch('/proofs/:id/reject')
  const nav = useNavigate()
  const proof = useProof(id)
  const invoices = useMockInvoices('tf-0412')
  const [picked, setPicked] = useState<string[]>(['INV-2026-01188', 'INV-2026-01215'])
  const [treat, setTreat] = useState(0)
  // Design shows these three as candidates; real filter by customer/open status comes with M3 data (Phase 5).
  const rows = ['INV-2026-01188', 'INV-2026-01215', 'INV-2026-01290']
    .map((x) => invoices.find((i) => i.id === x)!)
  const sum = rows.filter((i) => picked.includes(i.id)).reduce((s, i) => s + i.total, 0)
  const diff = PROOF_AMOUNT - sum
  const toggle = (i: string) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))
  const treatments = ['Keep as credit on account', 'Apply to INV-2026-01290', 'Flag for refund']

  return (
    <AppShell>
      <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
        <div className="hx-rowf"><Link className="hx-btn hx-btn--ghost" to="/proofs">Back to queue</Link><h1 className="hx-h2">Review proof · {proof.name}</h1></div>
        <span className="hx-cap">Received {proof.received} · Payment slip.pdf · 3 of 23</span>
      </div>

      <div className="hx-split">
        <section className="hx-card" style={{ flex: '1 1 400px', minWidth: 0 }} aria-label="Payment proof">
          <div className="hx-rowf" style={{ justifyContent: 'space-between' }}><h2 className="hx-h3">Proof</h2><div className="hx-rowf"><button className="hx-chip">Zoom in</button><button className="hx-chip">Rotate</button></div></div>
          <div className="hx-slip" role="img" aria-label="Sample bank transfer slip showing RM 12,480.00">
            <span style={{ fontWeight: 800, fontSize: 16 }}>Transfer successful</span><hr />
            <div className="hx-sw"><span>Amount</span><strong><span className="hx-hl">RM 12,480.00</span></strong></div>
            <div className="hx-sw"><span>Date</span><strong><span className="hx-hl">01 Dec 2026, 10:38</span></strong></div>
            <div className="hx-sw"><span>Reference</span><strong><span className="hx-hl">TF-NOV-0412</span></strong></div>
            <hr />
            <div className="hx-sw"><span>From</span><span>Teratai Foods Sdn Bhd</span></div>
            <div className="hx-sw"><span>To</span><span>Company bank account</span></div>
            <div className="hx-sw"><span>Transaction ID</span><span>20261201-884201</span></div>
          </div>
          <span className="hx-cap">Sample slip. Highlighted text is what OCR read.</span>
        </section>

        <section className="hx-col" style={{ flex: '1.3 1 520px' }}>
          <div className="hx-card">
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}><h2 className="hx-h3">OCR result</h2><span className="hx-badge hx-badge--won">High confidence</span></div>
            <div className="hx-split" style={{ gap: 16 }}>
              <div className="hx-field" style={{ flex: '1 1 140px' }}><label htmlFor="a">Amount (RM)</label><input id="a" className="hx-input" defaultValue="12,480.00" /></div>
              <div className="hx-field" style={{ flex: '1 1 140px' }}><label htmlFor="d">Date</label><input id="d" className="hx-input" defaultValue="01 Dec 2026" /></div>
              <div className="hx-field" style={{ flex: '1 1 140px' }}><label htmlFor="r">Reference</label><input id="r" className="hx-input" defaultValue="TF-NOV-0412" /></div>
            </div>
            <span className="hx-cap">Check each value against the image. Edit anything wrong.</span>
          </div>

          <div className="hx-card">
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}><h2 className="hx-h3">Invoice picker</h2><span className="hx-cap">M3 synced today 09:30</span></div>
            <div className="hx-split" style={{ gap: 16 }}>
              <div className="hx-field" style={{ flex: '1 1 220px' }}><label htmlFor="c">Customer</label><input id="c" className="hx-input" defaultValue="Teratai Foods Sdn Bhd · TF-0412" /></div>
              <div className="hx-field" style={{ flex: '1 1 160px' }}><label htmlFor="s">Invoice search</label><input id="s" className="hx-input" placeholder="INV number" /></div>
            </div>
            <div className="hx-col hx-scroll" style={{ gap: 8 }}>
              <div className="hx-tr hx-tr--head" style={{ ['--cols' as string]: cols }}><span></span><span>Invoice</span><span>Due</span><span>Total</span><span>Apply</span></div>
              {rows.map((i) => {
                const on = picked.includes(i.id)
                return (
                  <div key={i.id} className={'hx-tr' + (on ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: cols }}>
                    <input type="checkbox" checked={on} onChange={() => toggle(i.id)} aria-label={`Select ${i.id}`} />
                    <strong>{i.id}</strong><span>{i.due}</span><span>{rm(i.total)}</span>
                    {on ? <strong>{rm(i.total)}</strong> : <span className="hx-muted">Not applied</span>}
                  </div>
                )
              })}
            </div>
            {diff !== 0 && (
              <>
                <div className="hx-banner" role="status">
                  Proof is {rm(Math.abs(diff))} {diff > 0 ? 'more' : 'less'} than the selected invoices ({rm(sum)}). Choose how to record the difference before verifying.
                </div>
                <div className="hx-rowf" role="radiogroup" aria-label="Difference treatment">
                  {treatments.map((t, k) => (
                    <button key={t} role="radio" aria-checked={treat === k} onClick={() => setTreat(k)} className={'hx-radio' + (treat === k ? ' hx-radio--on' : '')} style={{ cursor: 'pointer', background: treat === k ? undefined : 'transparent', color: treat === k ? undefined : 'var(--ink)' }}>
                      <span className="hx-dot" />{t}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="hx-card hx-card--cream">
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
              <div>
                <span className="hx-lbl">Matched {rm(PROOF_AMOUNT)} · {picked.length} invoices{diff > 0 ? ` + ${rm(diff)} credit` : ''}</span><br />
                <span className="hx-cap">Writes status to the conversation and customer record. Proof leaves the queue.</span>
              </div>
              <div className="hx-rowf">
                <Link className="hx-btn hx-btn--ghost" to={`/proofs/${proof.id}/reject`} style={{ background: 'var(--surface)' }}>Reject</Link>
                <button className="hx-btn hx-btn--primary" onClick={() => nav('/proofs')} disabled={picked.length === 0}>Verify</button>
              </div>
            </div>
          </div>
        </section>
      </div>
      {rejecting && <RejectDialog proofId={proof.id} />}
    </AppShell>
  )
}
