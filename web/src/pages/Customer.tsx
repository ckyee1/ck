import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AppShell from '../components/AppShell'
import {
  firstConversationId, fmtDateTime, fmtDay, fmtStamp, initialsOf, rm, syncWarning,
  useCustomerRecord, useInvoiceProofs, useSyncState, type InvoiceStatus,
} from '../hooks'

const cols = '1.4fr 1fr 1fr 1.2fr'
const badge: Record<InvoiceStatus, string> = { unpaid: 'hx-badge--pend', matched: 'hx-badge--dark', verified: 'hx-badge--won' }
type F = 'all' | InvoiceStatus
const filters: F[] = ['all', 'unpaid', 'matched', 'verified']
const cap = (s: string) => s[0].toUpperCase() + s.slice(1)

export default function Customer() {
  const { id } = useParams()
  const rec = useCustomerRecord(id)
  const sync = useSyncState()
  const [f, setF] = useState<F>('all')
  const [sel, setSel] = useState<string | null>(null)
  const data = rec.data
  const invoices = data?.invoices ?? []
  const cur = invoices.find((i) => i.id === sel) ?? invoices[0]
  const proofs = useInvoiceProofs(cur?.id)

  if (rec.loading && !data) return <AppShell><p className="hx-cap" role="status">Loading…</p></AppShell>
  if (rec.error) return <AppShell><div className="hx-banner hx-banner--err" role="alert">Could not load customer: {rec.error}</div></AppShell>
  if (!data) return <AppShell><div className="hx-card"><h1 className="hx-h2">Account not found</h1><Link className="hx-btn hx-btn--ghost" to="/customers">Back to customers</Link></div></AppShell>

  const { customer: c, links } = data
  const active = links.filter((l) => !l.unlinked_at)
  const convId = active.map(firstConversationId).find(Boolean)
  const count = (s: F) => (s === 'all' ? invoices.length : invoices.filter((i) => i.status === s).length)
  const shown = invoices.filter((i) => f === 'all' || i.status === f)
  const warn = syncWarning(sync.data)
  const lastOk = sync.data?.lastOkAt

  return (
    <AppShell>
      <div className="hx-rowf" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div className="hx-rowf" style={{ gap: 16 }}>
          <span className="hx-avatar" style={{ width: 64, height: 64, fontSize: 20 }} aria-hidden="true">{initialsOf(c.name)}</span>
          <div>
            <h1 className="hx-h1">{c.name}</h1>
            <span className="hx-cap">Account {c.account} · {c.phone ?? 'No phone'} · {active.length ? `Linked to ${active.map((l) => l.contact.phone).join(', ')}` : 'No WhatsApp contact linked'}</span>
          </div>
        </div>
        {convId && <Link className="hx-btn hx-btn--primary" to={`/inbox/${convId}`}>Open conversation</Link>}
      </div>

      <div className="hx-rowf" style={{ gap: 16 }}>
        <div className="hx-stat hx-stat--amber"><div className="hx-stat__n">{count('unpaid')}</div><div className="hx-stat__l">Unpaid invoices</div></div>
        <div className="hx-stat hx-stat--cream"><div className="hx-stat__n">{count('matched')}</div><div className="hx-stat__l">Matched, not verified</div></div>
        <div className="hx-stat hx-stat--green"><div className="hx-stat__n">{count('verified')}</div><div className="hx-stat__l">Verified</div></div>
        {warn && <div className="hx-banner hx-banner--err" style={{ flex: '1 1 300px' }} role="alert">{warn}</div>}
      </div>

      <div className="hx-split">
        <section className="hx-col hx-scroll" style={{ flex: '1.6 1 600px', gap: 8 }} aria-label="Invoices">
          <div className="hx-rowf" style={{ justifyContent: 'space-between' }}><h2 className="hx-h3">M3 invoices</h2><span className="hx-cap">{lastOk ? `Last synced ${fmtStamp(lastOk)}` : 'Never synced'}</span></div>
          <div className="hx-rowf">
            {filters.map((s) => (
              <button key={s} className={'hx-chip' + (f === s ? ' hx-chip--on' : '')} onClick={() => setF(s)}>{cap(s)} · {count(s)}</button>
            ))}
          </div>
          <div className="hx-tr hx-tr--head" style={{ ['--cols' as string]: cols }}><span>Invoice</span><span>Due</span><span>Total</span><span>Status</span></div>
          {shown.map((i) => (
            <button key={i.id} onClick={() => setSel(i.id)} className={'hx-tr' + (i.id === cur?.id ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: cols, textAlign: 'left', cursor: 'pointer', width: '100%' }} aria-pressed={i.id === cur?.id}>
              <strong>{i.invoice_no}</strong><span>{fmtDay(i.due_date)}</span><span>{rm(i.total)}</span>
              <span className={'hx-badge ' + badge[i.status]} style={{ justifySelf: 'start' }}>{cap(i.status)}</span>
            </button>
          ))}
          {shown.length === 0 && <span className="hx-cap" role="status">No invoices to show.</span>}
        </section>

        <aside className="hx-panel" style={{ flex: '1 1 340px', minWidth: 300 }} aria-label="Invoice detail">
          {cur ? (
            <>
              <h2 className="hx-h3" style={{ color: 'var(--on-panel)' }}>{cur.invoice_no}</h2>
              <span className="hx-cap">{rm(cur.total)} · Due {fmtDay(cur.due_date)} · {cap(cur.status)}</span>
              {(proofs.data ?? []).map((p) => (
                <div key={p.proof.id} className="hx-card hx-card--cream" style={{ boxShadow: 'none', borderRadius: 16 }}>
                  <span className="hx-lbl">{p.proof.media?.filename ?? 'Payment proof'}</span>
                  <span className="hx-cap">{rm(p.amount)} applied · {p.proof.status} · {fmtDateTime(p.proof.created_at)}</span>
                  <Link to={`/proofs/${p.proof.id}`} className="hx-lbl" style={{ color: 'var(--green-text)' }}>Open proof</Link>
                </div>
              ))}
              {proofs.data?.length === 0 && <span className="hx-cap">No payment proof matched to this invoice yet.</span>}
              {convId && (
                <div className="hx-card hx-card--cream" style={{ boxShadow: 'none', borderRadius: 16 }}>
                  <span className="hx-lbl">Conversation</span>
                  <Link to={`/inbox/${convId}`} className="hx-lbl" style={{ color: 'var(--green-text)' }}>Open conversation</Link>
                </div>
              )}
            </>
          ) : <span className="hx-cap">No invoices synced for this account.</span>}

          <h3 className="hx-lbl" style={{ color: 'var(--on-panel)' }}>Link history</h3>
          {links.length === 0 && <span className="hx-cap">No WhatsApp contact linked.</span>}
          {links.map((l) => {
            const cv = firstConversationId(l)
            return (
              <div key={l.id} className="hx-step">
                <span className={'hx-step__n' + (l.unlinked_at ? '' : ' hx-step__n--done')} aria-hidden="true">{l.unlinked_at ? '–' : '✓'}</span>
                <span className="hx-cap">
                  {fmtDay(l.linked_at)} · {l.contact.phone} linked{l.by ? ` by ${l.by.name}` : ''}{l.unlinked_at ? ` · replaced ${fmtDay(l.unlinked_at)}` : ''}
                  {cv && !l.unlinked_at && <> · <Link to={`/link/${cv}`} style={{ color: 'var(--green-text)', fontWeight: 700 }}>Change link</Link></>}
                </span>
              </div>
            )
          })}
        </aside>
      </div>
    </AppShell>
  )
}
