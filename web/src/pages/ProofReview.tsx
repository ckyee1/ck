import { useEffect, useRef, useState } from 'react'
import { Link, useMatch, useNavigate, useParams } from 'react-router-dom'
import AppShell from '../components/AppShell'
import RejectDialog from '../components/RejectDialog'
import { useAuth } from '../auth/AuthContext'
import {
  TREATMENTS, claimProof, findCustomers, fmtDateTime, fmtDay, fmtStamp, isPdf, lockedByOther, proofLabel, releaseProof, rerunOcr, rm,
  nextProofId, reopenProof, saveProofFields, syncWarning, useOpenInvoices, useProofDetail, useSignedUrl, useSyncState, verifyProof,
  type CustomerHit, type Treatment,
} from '../hooks'

const cols = '28px 1.2fr 1fr 1fr 1.1fr'
const num = (s: string) => (/^\d+(\.\d{1,2})?$/.test(s.replace(/,/g, '').trim()) ? Number(s.replace(/,/g, '')) : null)
const r2 = (n: number) => Math.round(n * 100) / 100

// key = proof id so form, customer and allocations reset when moving to another proof
export default function ProofReview() {
  return <ProofReviewInner key={useParams().id} />
}

function ProofReviewInner() {
  const { id } = useParams()
  const rejecting = !!useMatch('/proofs/:id/reject')
  const nav = useNavigate()
  const { profile } = useAuth()
  const me = profile?.user_id
  const { proof, lastInboundAt, dup, loading, error } = useProofDetail(id)
  const sync = useSyncState()

  const [amount, setAmount] = useState('')
  const [date, setDate] = useState('')
  const [ref, setRef] = useState('')
  const dirty = useRef(false)
  const [custId, setCustId] = useState<string | null>(null)
  const [custName, setCustName] = useState('')
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<CustomerHit[]>([])
  const [alloc, setAlloc] = useState<Record<string, string>>({})
  const [treat, setTreat] = useState<Treatment>('credit')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const claimed = useRef<string | null>(null)

  const final = proof?.status === 'verified' || proof?.status === 'rejected'
  const locked = !!proof && lockedByOther(proof, me)
  const readOnly = !proof || final || locked

  // Claim once per proof so two agents do not work the same slip.
  useEffect(() => {
    if (!proof || final || locked || claimed.current === proof.id) return
    claimed.current = proof.id
    claimProof(proof.id).then((e) => e && setMsg(e))
  }, [proof, final, locked])

  // Seed the form from the proof; OCR may land while the page is open, so keep following until the agent edits.
  useEffect(() => {
    if (!proof || dirty.current) return
    setAmount(proof.amount != null ? String(proof.amount) : '')
    setDate(proof.paid_date ?? '')
    setRef(proof.reference ?? '')
  }, [proof?.id, proof?.amount, proof?.paid_date, proof?.reference]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (proof?.customer_id && custId === null) { setCustId(proof.customer_id); setCustName(`${proof.customer_name} · ${proof.account}`) }
  }, [proof, custId])

  useEffect(() => {
    if (!q.trim()) { setHits([]); return }
    let live = true
    findCustomers(q.trim()).then((r) => live && setHits(r.slice(0, 6))).catch(() => {})
    return () => { live = false }
  }, [q])

  const { rows: invoices, loading: invLoading } = useOpenInvoices(custId)
  const url = useSignedUrl(proof?.storage_path)

  const proofAmt = num(amount)
  const remainingOf = (i: { total: number; verified_amount: number }) => r2(i.total - i.verified_amount)
  const picked = invoices.filter((i) => alloc[i.id] !== undefined)
  const allocNums = picked.map((i) => num(alloc[i.id] ?? ''))
  const allocBad = allocNums.some((n, k) => n === null || n <= 0 || n > remainingOf(picked[k]))
  const sum = r2(allocNums.reduce<number>((s, n) => s + (n ?? 0), 0))
  const diff = proofAmt != null ? r2(proofAmt - sum) : null

  const toggle = (i: (typeof invoices)[number]) =>
    setAlloc((a) => {
      if (a[i.id] !== undefined) { const { [i.id]: _, ...rest } = a; return rest }
      const used = Object.values(a).reduce((s, v) => s + (num(v) ?? 0), 0)
      const left = proofAmt != null ? Math.max(0, r2(proofAmt - used)) : remainingOf(i)
      return { ...a, [i.id]: String(left > 0 ? Math.min(left, remainingOf(i)) : remainingOf(i)) }
    })

  const touch = (set: (v: string) => void) => (v: string) => { dirty.current = true; set(v) }
  const save = async () => {
    if (!proof) return null
    return saveProofFields(proof.id, proofAmt, date || null, ref)
  }
  const onSave = async () => { setBusy(true); const e = await save(); setBusy(false); setMsg(e ?? 'Values saved.') }
  const onOcr = async () => { if (!proof) return; setBusy(true); dirty.current = false; const e = await rerunOcr(proof.id); setBusy(false); setMsg(e ? `OCR: ${e}` : 'OCR finished.') }
  const back = async () => {
    if (proof && !final && proof.claimed_by === me) await releaseProof(proof.id)
    nav('/proofs')
  }
  const verify = async () => {
    if (!proof) return
    setBusy(true); setMsg(null)
    const e1 = await save()
    const e2 = e1 ?? (await verifyProof(proof.id, picked.map((i, k) => ({ invoice_id: i.id, amount: allocNums[k]! })), diff && diff > 0 ? treat : null))
    setBusy(false)
    if (e2) setMsg(e2)
    else nav(await nextProofId(proof.id, me).then((n) => (n ? `/proofs/${n}` : '/proofs')))
  }
  const reopen = async () => {
    if (!proof) return
    const reason = window.prompt('Why is this proof being reopened? (kept in the audit log)')
    if (!reason?.trim()) return
    setBusy(true)
    const e = await reopenProof(proof.id, reason.trim())
    setBusy(false)
    if (e) setMsg(e)
    else { claimed.current = null; setMsg('Proof reopened. Allocations were removed and the invoices are unpaid again.') }
  }
  const canReopen = final && (profile?.role === 'finance_lead' || profile?.role === 'admin')

  if (loading && !proof) return <AppShell><p className="hx-cap" role="status">Loading…</p></AppShell>
  if (error || !proof) return <AppShell><div className="hx-banner hx-banner--err" role="alert">{error ?? 'Proof not found.'} <Link to="/proofs">Back to queue</Link></div></AppShell>

  const canVerify = !readOnly && !busy && proofAmt !== null && proofAmt > 0 && picked.length > 0 && !allocBad && diff !== null && diff >= 0
  const warn = syncWarning(sync.data)
  const ocr = proof.ocr
  const conf = ocr?.error ? 'OCR failed' : ocr?.confidence === 'high' ? 'High confidence' : ocr?.confidence ? `${ocr.confidence[0].toUpperCase()}${ocr.confidence.slice(1)} confidence` : 'Reading slip…'

  return (
    <AppShell>
      <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
        <div className="hx-rowf"><button className="hx-btn hx-btn--ghost" onClick={back}>Back to queue</button><h1 className="hx-h2">Review proof · {proofLabel(proof)}</h1></div>
        <span className="hx-cap">Received {fmtDateTime(proof.created_at)} · {proof.filename ?? 'Payment slip'}</span>
      </div>

      {final && <div className="hx-banner" role="status">This proof was {proof.status}{proof.handled_at ? ` on ${fmtStamp(proof.handled_at)}` : ''}{proof.reject_reason ? ` (${proof.reject_reason})` : ''}. It is read-only. {canReopen && <button className="hx-chip" onClick={reopen} disabled={busy}>Reopen proof</button>}</div>}
      {locked && !final && <div className="hx-banner hx-banner--err" role="alert">{proof.claimed_name ?? 'Another agent'} is reviewing this proof. You can look, but not change it. The lock ends 30 minutes after they last opened it.</div>}
      {dup && (
        <div className="hx-banner hx-banner--err" role="alert">
          A similar proof exists: {dup.amount != null ? rm(dup.amount) : 'amount unknown'} from {proofLabel(dup)}, {dup.status}, received {fmtStamp(dup.created_at)}. <Link to={`/proofs/${dup.id}`} style={{ fontWeight: 700 }}>Open the earlier proof</Link>, then reject this one or continue.
        </div>
      )}
      {proof.unknown_sender && (
        <div className="hx-banner" role="status">
          {proof.phone} is not linked to a customer account. <Link to={`/link/${proof.conversation_id}`} style={{ fontWeight: 700 }}>Link sender to account</Link>, or pick the customer below for this proof only.
        </div>
      )}
      {msg && <div className="hx-banner" role="status">{msg}</div>}

      <div className="hx-split">
        <section className="hx-card" style={{ flex: '1 1 400px', minWidth: 0 }} aria-label="Payment proof">
          <h2 className="hx-h3">Proof</h2>
          {!url && <span className="hx-cap">Loading file…</span>}
          {url && isPdf(proof) && <iframe src={url} title="Payment slip PDF" style={{ width: '100%', height: 520, border: '1px solid var(--border-strong)', borderRadius: 12 }} />}
          {url && !isPdf(proof) && <img src={url} alt="Payment slip" style={{ width: '100%', maxHeight: 640, objectFit: 'contain', borderRadius: 12 }} />}
          {url && <a className="hx-cap" href={url} target="_blank" rel="noreferrer">Open in a new tab</a>}
        </section>

        <section className="hx-col" style={{ flex: '1.3 1 520px' }}>
          <div className="hx-card">
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
              <h2 className="hx-h3">OCR result</h2>
              <span className={'hx-badge ' + (ocr?.confidence === 'high' ? 'hx-badge--won' : 'hx-badge--plain')}>{conf}</span>
            </div>
            {ocr?.error && <div className="hx-banner" role="status">OCR could not read this slip ({ocr.error}). Type the values from the image.</div>}
            <div className="hx-split" style={{ gap: 16 }}>
              <div className="hx-field" style={{ flex: '1 1 140px' }}><label htmlFor="a">Amount (RM)</label><input id="a" className="hx-input" inputMode="decimal" value={amount} readOnly={readOnly} onChange={(e) => touch(setAmount)(e.target.value)} /></div>
              <div className="hx-field" style={{ flex: '1 1 140px' }}><label htmlFor="d">Date</label><input id="d" type="date" className="hx-input" value={date} readOnly={readOnly} onChange={(e) => touch(setDate)(e.target.value)} /></div>
              <div className="hx-field" style={{ flex: '1 1 140px' }}><label htmlFor="r">Reference</label><input id="r" className="hx-input" value={ref} readOnly={readOnly} onChange={(e) => touch(setRef)(e.target.value)} /></div>
            </div>
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
              <span className="hx-cap">Check each value against the image. Edit anything wrong.</span>
              <div className="hx-rowf">
                <button className="hx-chip" onClick={onOcr} disabled={readOnly || busy}>Re-run OCR</button>
                <button className="hx-chip" onClick={onSave} disabled={readOnly || busy}>Save values</button>
              </div>
            </div>
          </div>

          <div className="hx-card">
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
              <h2 className="hx-h3">Invoice picker</h2>
              <span className="hx-cap">{sync.data?.lastOkAt ? `M3 synced ${fmtStamp(sync.data.lastOkAt)}` : 'M3 never synced'}</span>
            </div>
            {warn && <div className="hx-banner hx-banner--err" role="alert">{warn}</div>}
            <div className="hx-split" style={{ gap: 16 }}>
              <div className="hx-field" style={{ flex: '1 1 260px' }}>
                <label htmlFor="c">Customer</label>
                <input id="c" className="hx-input" value={q || custName} placeholder="Search name, account or phone" readOnly={readOnly}
                  onChange={(e) => setQ(e.target.value)} />
                {hits.length > 0 && (
                  <div className="hx-col" style={{ gap: 4 }} role="listbox" aria-label="Customers">
                    {hits.map((h) => (
                      <button key={h.id} role="option" aria-selected={h.id === custId} className="hx-chip" style={{ textAlign: 'left' }}
                        onClick={() => { setCustId(h.id); setCustName(`${h.name} · ${h.account}`); setQ(''); setHits([]); setAlloc({}) }}>
                        {h.name} · {h.account}{h.phone_match ? ' · phone match' : ''}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <div className="hx-col hx-scroll" style={{ gap: 8 }}>
              <div className="hx-tr hx-tr--head" style={{ ['--cols' as string]: cols }}><span></span><span>Invoice</span><span>Due</span><span>Still unpaid</span><span>Apply (RM)</span></div>
              {invoices.map((i) => {
                const on = alloc[i.id] !== undefined
                return (
                  <div key={i.id} className={'hx-tr' + (on ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: cols }}>
                    <input type="checkbox" checked={on} disabled={readOnly} onChange={() => toggle(i)} aria-label={`Select ${i.invoice_no}`} />
                    <strong>{i.invoice_no}</strong><span>{fmtDay(i.due_date)}</span><span>{rm(remainingOf(i))}</span>
                    {on
                      ? <input className="hx-input" inputMode="decimal" aria-label={`Amount for ${i.invoice_no}`} value={alloc[i.id]} readOnly={readOnly} onChange={(e) => setAlloc((a) => ({ ...a, [i.id]: e.target.value }))} />
                      : <span className="hx-muted">Not applied</span>}
                  </div>
                )
              })}
              {!custId && <span className="hx-cap" role="status">Pick a customer to see their open invoices.</span>}
              {custId && !invLoading && invoices.length === 0 && <span className="hx-cap" role="status">No open invoices for this customer.</span>}
            </div>
            {allocBad && <div className="hx-banner hx-banner--err" role="alert">Each applied amount must be a number above 0 and no more than what is still unpaid on that invoice.</div>}
            {diff !== null && diff !== 0 && picked.length > 0 && !allocBad && (
              diff < 0
                ? <div className="hx-banner hx-banner--err" role="alert">You applied {rm(Math.abs(diff))} more than the proof amount.</div>
                : (
                  <>
                    <div className="hx-banner" role="status">
                      Proof is {rm(diff)} more than the amounts applied ({rm(sum)}). Choose how to record the difference before verifying.
                    </div>
                    <div className="hx-rowf" role="radiogroup" aria-label="Difference treatment">
                      {TREATMENTS.map(([k, label]) => (
                        <button key={k} role="radio" aria-checked={treat === k} disabled={readOnly} onClick={() => setTreat(k)} className={'hx-radio' + (treat === k ? ' hx-radio--on' : '')} style={{ cursor: 'pointer', background: treat === k ? undefined : 'transparent', color: treat === k ? undefined : 'var(--ink)' }}>
                          <span className="hx-dot" />{label}
                        </button>
                      ))}
                    </div>
                  </>
                )
            )}
          </div>

          <div className="hx-card hx-card--cream">
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
              <div>
                <span className="hx-lbl">{proofAmt != null ? `Proof ${rm(proofAmt)}` : 'Enter the proof amount'} · {picked.length} invoice{picked.length === 1 ? '' : 's'}{diff && diff > 0 ? ` + ${rm(diff)} (${TREATMENTS.find((t) => t[0] === treat)![1].toLowerCase()})` : ''}</span><br />
                <span className="hx-cap">Writes status to the conversation and customer record. Proof leaves the queue.</span>
              </div>
              <div className="hx-rowf">
                {readOnly
                  ? <span className="hx-btn hx-btn--ghost" aria-disabled="true" style={{ background: 'var(--surface)', opacity: 0.5 }}>Reject</span>
                  : <Link className="hx-btn hx-btn--ghost" to={`/proofs/${proof.id}/reject`} style={{ background: 'var(--surface)' }}>Reject</Link>}
                <button className="hx-btn hx-btn--primary" onClick={verify} disabled={!canVerify}>{busy ? 'Working…' : 'Verify'}</button>
              </div>
            </div>
          </div>
        </section>
      </div>
      {rejecting && !readOnly && <RejectDialog proof={proof} lastInboundAt={lastInboundAt} />}
    </AppShell>
  )
}
