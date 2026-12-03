import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { REJECT_REASONS, nextProofId, proofLabel, rejectProof, rm, sendTemplate, templateVarCount, useTemplates, type ProofRow } from '../hooks'

const WINDOW_MS = 24 * 3600e3

export default function RejectDialog({ proof, lastInboundAt }: { proof: ProofRow; lastInboundAt: string | null }) {
  const templates = useTemplates().filter((t) => templateVarCount(t.body) === 0) // reject message has no values to fill
  const [reason, setReason] = useState(0)
  const [tpl, setTpl] = useState('') // '' = send nothing
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const nav = useNavigate()
  const me = useAuth().profile?.user_id
  const chosen = templates.find((t) => t.id === tpl)
  const open = !!lastInboundAt && Date.now() - Date.parse(lastInboundAt) < WINDOW_MS
  const hoursAgo = lastInboundAt ? Math.floor((Date.now() - Date.parse(lastInboundAt)) / 3600e3) : null

  const submit = async () => {
    setBusy(true); setErr(null)
    let messageId: string | null = null
    if (tpl) {
      const r = await sendTemplate(proof.conversation_id, tpl)
      if (!r.ok) { setErr(`Template not sent: ${r.error}. Nothing was rejected.`); setBusy(false); return }
      messageId = r.message_id // a failed delivery still shows in the thread with Retry
    }
    const e = await rejectProof(proof.id, REJECT_REASONS[reason], messageId)
    setBusy(false)
    if (e) setErr(e)
    else nav(await nextProofId(proof.id, me).then((n) => (n ? `/proofs/${n}` : '/proofs')))
  }

  return (
    <div className="hx-dlg-back">
      <div className="hx-dlg" role="dialog" aria-modal="true" aria-labelledby="rt">
        <h2 className="hx-h2" id="rt">Reject this proof</h2>
        <span className="hx-cap">{proofLabel(proof)} · {proof.amount != null ? rm(proof.amount) : 'amount unknown'} · {proof.filename ?? 'Payment slip'}</span>
        <div className="hx-banner" role="status">
          {open
            ? `Reply window is open. You can send an approved template, or reject without a message.`
            : `Reply window closed${hoursAgo != null ? ` ${hoursAgo} h ago` : ' (customer never wrote in)'}. Free text is blocked. Only an approved template can be sent.`}
        </div>

        <div className="hx-col" style={{ gap: 8 }}>
          <span className="hx-lbl" id="rr">Reason</span>
          <div className="hx-split" role="radiogroup" aria-labelledby="rr" style={{ gap: 8 }}>
            {REJECT_REASONS.map((r, i) => (
              <button key={r} role="radio" aria-checked={reason === i} onClick={() => setReason(i)}
                className={'hx-radio' + (reason === i ? ' hx-radio--on' : '')}
                style={{ flex: '1 1 280px', cursor: 'pointer', background: reason === i ? undefined : 'transparent', color: reason === i ? undefined : 'var(--ink)' }}>
                <span className="hx-dot" />{r}
              </button>
            ))}
          </div>
        </div>

        <div className="hx-field"><label htmlFor="t">Template</label>
          <select id="t" className="hx-input" value={tpl} onChange={(e) => setTpl(e.target.value)}>
            <option value="">Do not send a message</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
        {chosen && (
          <div className="hx-card hx-card--cream" style={{ boxShadow: 'none', borderRadius: 16 }}>
            <span className="hx-cap">Preview sent to {proof.phone}</span>
            <span className="hx-lbl" style={{ fontWeight: 500 }}>{chosen.body}</span>
          </div>
        )}
        <span className="hx-cap">Reason and reply are saved on the proof record.</span>
        {err && <div className="hx-banner hx-banner--err" role="alert">{err}</div>}

        <div className="hx-rowf" style={{ justifyContent: 'flex-end' }}>
          <Link className="hx-btn hx-btn--ghost" to={`/proofs/${proof.id}`}>Cancel</Link>
          <button className="hx-btn hx-btn--primary" onClick={submit} disabled={busy}>{busy ? 'Working…' : tpl ? 'Reject and send template' : 'Reject'}</button>
        </div>
      </div>
    </div>
  )
}
