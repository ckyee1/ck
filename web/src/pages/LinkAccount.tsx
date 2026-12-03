import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import AppShell from '../components/AppShell'
import { digitsOf, findCustomers, fmtDay, fmtStamp, linkContact, useConversationContact, type CustomerHit } from '../hooks'

const cols = '28px 1.6fr 1fr 1fr'

export default function LinkAccount() {
  const { contactId: convId } = useParams() // route param holds the conversation id
  const nav = useNavigate()
  const info = useConversationContact(convId)
  const contact = info.data?.conv.contact
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<CustomerHit[]>([])
  const [searched, setSearched] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const phone = contact ? digitsOf(contact.phone) : ''

  // Phone match fires on load and again on every text change; q is empty at first so the phone alone decides.
  useEffect(() => {
    if (!contact) return
    let live = true
    findCustomers(q.trim(), q.trim() ? '' : phone)
      .then((r) => { if (!live) return; setHits(r); setSearched(true); setSel((s) => (r.some((x) => x.id === s) ? s : r.length === 1 ? r[0].id : null)); setErr(null) })
      .catch((e) => live && setErr(e.message))
    return () => { live = false }
  }, [q, phone, contact])

  if (info.loading && !info.data) return <AppShell><p className="hx-cap" role="status">Loading…</p></AppShell>
  if (!info.data || !contact) return <AppShell><div className="hx-banner hx-banner--err" role="alert">{info.error ?? 'Conversation not found.'}</div></AppShell>

  const cur = hits.find((h) => h.id === sel)
  const phoneHits = hits.filter((h) => h.phone_match)
  const back = `/inbox/${info.data.conv.id}`
  const linkedNow = info.data.history.find((h) => !h.unlinked_at)

  const link = async () => {
    if (!cur) return
    setBusy(true)
    const e = await linkContact(contact.id, cur.id)
    setBusy(false)
    if (e) setErr(e)
    else nav('/customers/' + encodeURIComponent(cur.account))
  }

  return (
    <AppShell>
      <div className="hx-rowf"><Link className="hx-btn hx-btn--ghost" to={back}>Back to conversation</Link><h1 className="hx-h2">Link to account</h1></div>
      <div className="hx-split">
        <section className="hx-card" style={{ flex: '0 1 380px', minWidth: 300 }} aria-label="Contact">
          <h2 className="hx-h3">Contact</h2>
          <div className="hx-rowf"><span className="hx-avatar" aria-hidden="true">+</span><div><strong>{contact.phone}</strong><br /><span className="hx-cap">{linkedNow ? `Linked to ${linkedNow.customer.name}` : 'Not linked to an account'}</span></div></div>
          {info.data.last && (
            <div className="hx-card hx-card--cream" style={{ boxShadow: 'none', borderRadius: 16 }}>
              <span className="hx-cap">Last message · {fmtStamp(info.data.last.created_at)}</span>
              <span className="hx-lbl" style={{ fontWeight: 500 }}>{info.data.last.body ?? `[${info.data.last.type}]`}</span>
            </div>
          )}
          {info.data.history.length > 0 && (
            <>
              <h3 className="hx-lbl">Link history</h3>
              {info.data.history.map((h) => (
                <span key={h.id} className="hx-cap">{fmtDay(h.linked_at)} · {h.customer.name} ({h.customer.account}){h.by ? ` by ${h.by.name}` : ''}{h.unlinked_at ? ` · replaced ${fmtDay(h.unlinked_at)}` : ' · current'}</span>
              ))}
            </>
          )}
        </section>

        <section className="hx-col" style={{ flex: '1 1 560px' }} aria-label="Find account">
          <div className="hx-card">
            <h2 className="hx-h3">Search M3 customers</h2>
            <div className="hx-field"><label htmlFor="s">Name, account number or phone</label><input id="s" className="hx-input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Leave empty to match on this phone number" /></div>
            {!q.trim() && phoneHits.length > 1 && <div className="hx-banner" role="status">This number matches {phoneHits.length} accounts. Pick the right one.</div>}
            {err && <div className="hx-banner hx-banner--err" role="alert">{err}</div>}
            <div className="hx-col" style={{ gap: 8 }} role="radiogroup" aria-label="Accounts">
              {hits.map((a) => (
                <button key={a.id} role="radio" aria-checked={a.id === sel} onClick={() => setSel(a.id)} className={'hx-tr' + (a.id === sel ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: cols, textAlign: 'left', cursor: 'pointer', width: '100%' }}>
                  <span className="hx-dot" style={a.id === sel ? { background: 'var(--ink)' } : undefined} />
                  <span><strong>{a.name}</strong><br /><span className="hx-cap">{a.account} · {a.phone ?? 'no phone'}</span></span>
                  <span>{a.unpaid} unpaid</span>
                  <span className={a.phone_match ? undefined : 'hx-muted'}>{a.phone_match ? 'Phone match' : 'Name match'}</span>
                </button>
              ))}
            </div>
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
              <span className="hx-cap">Wrong link? You can change it later. Every change is kept in history.</span>
              <div className="hx-rowf">
                <Link className="hx-btn hx-btn--ghost" to={back}>Leave unlinked</Link>
                <button className="hx-btn hx-btn--primary" disabled={!cur || busy} onClick={link}>Link to {cur?.name.split(' ').slice(0, 2).join(' ') ?? '…'}</button>
              </div>
            </div>
          </div>
          {searched && hits.length === 0 && (
            <div className="hx-card" style={{ border: '2px dashed var(--border-strong)', boxShadow: 'none' }} role="status">
              <h3 className="hx-h3">No match found</h3>
              <span className="hx-cap">{q.trim() ? 'Try another name or account number.' : 'No account has this phone number. Search by name or account number.'} The contact can stay unlinked.</span>
            </div>
          )}
        </section>
      </div>
    </AppShell>
  )
}
