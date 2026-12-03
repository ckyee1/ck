import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useRejectOptions } from '../hooks'

export default function RejectDialog({ proofId }: { proofId: string }) {
  const { reasons, templates } = useRejectOptions()
  const [reason, setReason] = useState(0)
  const nav = useNavigate()
  return (
    <div className="hx-dlg-back">
      <div className="hx-dlg" role="dialog" aria-modal="true" aria-labelledby="rt">
        <h2 className="hx-h2" id="rt">Reject this proof</h2>
        <span className="hx-cap">Teratai Foods Sdn Bhd · RM 12,480.00 · Payment slip.pdf</span>
        <div className="hx-banner" role="status">Reply window closed 3 h ago. Free text is blocked. Only an approved template can be sent.</div>

        <div className="hx-col" style={{ gap: 8 }}>
          <span className="hx-lbl" id="rr">Reason</span>
          <div className="hx-split" role="radiogroup" aria-labelledby="rr" style={{ gap: 8 }}>
            {reasons.map((r, i) => (
              <button key={r} role="radio" aria-checked={reason === i} onClick={() => setReason(i)}
                className={'hx-radio' + (reason === i ? ' hx-radio--on' : '')}
                style={{ flex: '1 1 280px', cursor: 'pointer', background: reason === i ? undefined : 'transparent', color: reason === i ? undefined : 'var(--ink)' }}>
                <span className="hx-dot" />{r}
              </button>
            ))}
          </div>
        </div>

        <div className="hx-field"><label htmlFor="t">Template</label>
          <select id="t" className="hx-input">{templates.map((t) => <option key={t}>{t}</option>)}</select>
        </div>
        <div className="hx-card hx-card--cream" style={{ boxShadow: 'none', borderRadius: 16 }}>
          <span className="hx-cap">Preview sent to +60 12-345 6789</span>
          <span className="hx-lbl" style={{ fontWeight: 500 }}>Hi Teratai Foods, we could not match your payment of RM 12,480.00 to your invoices. Please check the amount and send a new slip. Thank you.</span>
        </div>
        <span className="hx-cap">Reason and reply are saved on the proof record.</span>

        <div className="hx-rowf" style={{ justifyContent: 'flex-end' }}>
          <Link className="hx-btn hx-btn--ghost" to={`/proofs/${proofId}`}>Cancel</Link>
          <button className="hx-btn hx-btn--primary" onClick={() => nav('/proofs')}>Reject and send template</button>
        </div>
      </div>
    </div>
  )
}
