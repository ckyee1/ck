import { useEffect, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import AppShell from '../components/AppShell'
import { useAuth } from '../auth/AuthContext'
import {
  assignConversation, claimConversation, fmtWhen, initialsOf, openMedia, releaseConversation, retryMessage,
  fillTemplate, sendTemplate, sendText, templateVarCount, useInbox, useStaff, useTemplates, useThread, type InboxRow,
} from '../hooks'

const statusLabel: Record<string, string> = { received: '', sending: 'Sending…', sent: 'Sent', delivered: 'Delivered', read: 'Read', failed: 'Failed to send' }
const buckets = [
  ['mine', 'Mine'],
  ['queue', 'Finance queue'],
  ['unassigned', 'Unassigned'],
] as const
type Bucket = (typeof buckets)[number][0]

const hm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })

function windowState(last: string | null) {
  if (!last) return { open: false, text: 'No inbound message yet. Only an approved template can start this conversation.' }
  const left = Date.parse(last) + 24 * 3600e3 - Date.now()
  if (left > 0) return { open: true, text: `Reply window open · ${Math.floor(left / 3600e3)} h ${Math.floor((left % 3600e3) / 60e3)} m left. Free text allowed.` }
  const ago = Math.floor(-left / 3600e3)
  return { open: false, text: `Reply window closed ${ago} h ago. Free text is blocked. Send an approved template.` }
}

export default function Inbox() {
  const { convId } = useParams()
  const [search] = useSearchParams()
  const focusMsg = search.get('m')
  const { profile } = useAuth()
  const { rows, loading, error } = useInbox()
  const templates = useTemplates()
  const staff = useStaff()
  const [bucket, setBucket] = useState<Bucket>('mine')
  const [tpl, setTpl] = useState(0)
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)

  const me = profile?.user_id
  const isLead = profile?.role !== 'agent'
  const bucketOf = (c: InboxRow): Bucket =>
    c.assignee === me ? 'mine' : !c.assignee && c.queue_id ? 'queue' : !c.assignee ? 'unassigned' : 'queue'
  const conv = rows.find((c) => c.id === convId) ?? rows.find((c) => bucketOf(c) === bucket) ?? rows[0]
  const { messages, loading: threadLoading } = useThread(conv?.id)
  const win = windowState(conv?.last_inbound_at ?? null)

  const mine = conv?.assignee === me
  const lockedByOther = !!conv?.assignee && !mine && !isLead
  const canReply = !!conv && !lockedByOther
  const tplSel = templates[tpl] ?? templates[0]
  const [vars, setVars] = useState<string[]>([])
  const need = tplSel ? templateVarCount(tplSel.body) : 0
  const varsOk = Array.from({ length: need }, (_, k) => vars[k]?.trim()).every(Boolean)

  useEffect(() => { setDraft(''); setActionError(null) }, [conv?.id])

  // Re-render every minute so the 24 h window text and the send controls follow the clock.
  const [, tick] = useState(0)
  useEffect(() => { const t = window.setInterval(() => tick((n) => n + 1), 60e3); return () => window.clearInterval(t) }, [])

  const logRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focusMsg) {
      const el = document.getElementById('msg-' + focusMsg)
      if (el) { el.scrollIntoView({ block: 'center' }); return }
    }
    logRef.current?.lastElementChild?.scrollIntoView({ block: 'end' })
  }, [messages, focusMsg])

  const run = async (fn: () => Promise<{ ok: boolean; error: string | null } | string | null>) => {
    setBusy(true)
    setActionError(null)
    const r = await fn()
    const err = typeof r === 'string' || r === null ? r : r.error
    if (err) setActionError(err)
    setBusy(false)
    return !err
  }

  const doSend = async () => {
    const t = draft.trim()
    if (!conv || !t || !win.open || !canReply) return
    // On failure the server still stores the message as 'failed' (thread shows Retry); other errors keep the draft.
    if (await run(() => sendText(conv.id, t))) setDraft('')
  }

  return (
    <AppShell>
      <div className="hx-split">
        <section className="hx-col" style={{ flex: '0 0 400px', minWidth: 320 }} aria-label="Conversations">
          <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
            <h1 className="hx-h2">Inbox</h1>
            <span className="hx-cap">{rows.length} open</span>
          </div>
          <div className="hx-rowf">
            {buckets.map(([k, l]) => (
              <button key={k} className={'hx-chip' + (bucket === k ? ' hx-chip--on' : '')} onClick={() => setBucket(k)}>
                {l} · {rows.filter((c) => bucketOf(c) === k).length}
              </button>
            ))}
          </div>
          {error && <div className="hx-banner hx-banner--err" role="alert">Could not load inbox: {error}</div>}
          {loading && <span className="hx-cap">Loading…</span>}
          {!loading && rows.length === 0 && <span className="hx-cap">No conversations yet. They appear when a customer messages the WhatsApp number.</span>}
          <div className="hx-col" style={{ gap: 8 }}>
            {rows.filter((c) => bucketOf(c) === bucket).map((c) => (
              <Link key={c.id} to={`/inbox/${c.id}`} className={'hx-tr' + (c.id === conv?.id ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: '40px 1fr auto' }}>
                <span className="hx-avatar" aria-hidden="true">{initialsOf(c.name)}</span>
                <span><strong>{c.name}</strong><br /><span className="hx-cap">{c.account ? '' : 'Not linked · '}{c.last_dir === 'out' ? 'Sent · ' : ''}{c.preview}</span></span>
                <span style={{ textAlign: 'right' }}>
                  <span className="hx-cap">{fmtWhen(c.last_at)}</span><br />
                  {c.last_status === 'failed' ? <span className="hx-badge hx-badge--lost">Failed</span>
                    : c.last_dir === 'in' && !c.assignee ? <span className="hx-badge hx-badge--new">New</span>
                    : <span className="hx-cap">{c.assignee_name}</span>}
                </span>
              </Link>
            ))}
          </div>
        </section>

        {conv ? (
          <section className="hx-card" style={{ flex: '1 1 520px', minWidth: 0, padding: 24, gap: 16 }} aria-label="Conversation thread">
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
              <div className="hx-rowf">
                <span className="hx-avatar" aria-hidden="true">{initialsOf(conv.name)}</span>
                <div>
                  <h2 className="hx-h3">{conv.name}</h2>
                  <span className="hx-cap">{conv.phone} · {conv.account ? `Account ${conv.account}` : 'Not linked'} · {mine ? 'Assigned to you' : conv.assignee_name ?? 'Unassigned'}</span>
                </div>
              </div>
              <div className="hx-rowf">
                {!mine && (!conv.assignee || isLead) && (
                  <button className="hx-btn hx-btn--ghost" disabled={busy} onClick={() => run(() => claimConversation(conv.id))}>{conv.assignee ? 'Take over' : 'Claim'}</button>
                )}
                {mine && <button className="hx-btn hx-btn--ghost" disabled={busy} onClick={() => run(() => releaseConversation(conv.id))}>Release</button>}
                {conv.account
                  ? <Link className="hx-btn hx-btn--ghost" to={`/customers/${encodeURIComponent(conv.account)}`}>Customer record</Link>
                  : <Link className="hx-btn hx-btn--ghost" to={`/link/${conv.id}`}>Link to account</Link>}
                <Link className="hx-btn hx-btn--primary" to="/proofs">Proof queue</Link>
              </div>
            </div>

            {isLead && (
              <div className="hx-field" style={{ maxWidth: 260 }}>
                <label htmlFor="asg" className="hx-cap">Assign to</label>
                <select id="asg" className="hx-input" value={conv.assignee ?? ''} disabled={busy}
                  onChange={(e) => run(() => assignConversation(conv.id, e.target.value || null))}>
                  <option value="">Unassigned (queue)</option>
                  {staff.map((s) => <option key={s.user_id} value={s.user_id}>{s.name} · {s.role}</option>)}
                </select>
              </div>
            )}

            {actionError && <div className="hx-banner hx-banner--err" role="alert">{actionError}</div>}
            {lockedByOther && <div className="hx-banner" role="status">This conversation is assigned to {conv.assignee_name}. You can read it. Ask a lead to take it over.</div>}
            <div className={'hx-banner' + (win.open ? ' hx-banner--ok' : '')} role="status"><span style={{ flex: 1 }}>{win.text}</span></div>

            <div ref={logRef} className="hx-col" style={{ gap: 12, padding: '8px 0' }} role="log" aria-live="polite" aria-label="Messages">
              {threadLoading && <span className="hx-cap" style={{ alignSelf: 'center' }}>Loading…</span>}
              {messages.map((m) => (
                <div key={m.id} id={'msg-' + m.id} className={'hx-bub ' + (m.direction === 'in' ? 'hx-bub--in' : 'hx-bub--out')}
                  style={m.id === focusMsg ? { outline: '3px solid var(--focus)', outlineOffset: 2 } : undefined}>
                  {m.media.map((f) => (
                    <span key={f.id} className="hx-file">
                      <span className="hx-lbl">{f.filename ?? f.mime ?? m.type}</span>
                      {f.size_bytes != null && <span className="hx-cap">{Math.max(1, Math.round(f.size_bytes / 1024))} KB</span>}
                      <button className="hx-lbl" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer', color: 'var(--green-text)' }} onClick={() => openMedia(f.storage_path)}>Open</button>
                    </span>
                  ))}
                  {m.body && <span>{m.body}</span>}
                  {!m.body && m.media.length === 0 && <span className="hx-cap">[{m.type}]</span>}
                  <span className="hx-cap">
                    {[hm(m.created_at), m.type === 'template' ? 'Template' : '', statusLabel[m.status], m.error].filter(Boolean).join(' · ')}
                    {m.direction === 'out' && m.status === 'failed' && canReply && (
                      <> · <button disabled={busy} onClick={() => run(() => retryMessage(m.id))} style={{ background: 'none', border: 0, padding: 0, font: 'inherit', textDecoration: 'underline', cursor: 'pointer', color: 'inherit' }}>Retry</button></>
                    )}
                  </span>
                </div>
              ))}
            </div>

            <div className="hx-col" style={{ gap: 8 }}>
              <label className="hx-lbl" htmlFor="reply">Reply</label>
              <textarea
                id="reply" className="hx-input" rows={3}
                placeholder={!canReply ? 'Assigned to someone else.' : win.open ? 'Type a message' : 'Window closed. Send a template instead.'}
                value={draft} disabled={!win.open || !canReply || busy}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend() } }}
              />
              <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
                <span className="hx-cap">Enter to send · Shift+Enter for a new line</span>
                <div className="hx-rowf">
                  <button className="hx-btn hx-btn--ghost" disabled={!win.open || !canReply || !tplSel || !varsOk} onClick={() => setDraft(fillTemplate(tplSel!.body, vars))}>Use template</button>
                  <button className="hx-btn hx-btn--primary" disabled={!win.open || !canReply || busy || !draft.trim()} onClick={doSend}>Send</button>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="hx-card" style={{ flex: '1 1 520px' }}><span className="hx-cap">Select a conversation.</span></section>
        )}

        <aside className="hx-panel" style={{ flex: '0 0 340px', minWidth: 300 }} aria-label="Template picker">
          <h2 className="hx-h3" style={{ color: 'var(--on-panel)' }}>Approved templates</h2>
          <p className="hx-cap" style={{ margin: 0 }}>After 24 h free text is blocked. Pick an approved template.</p>
          {templates.length === 0 && <span className="hx-cap">No approved templates yet.</span>}
          {templates.map((t, i) => (
            <button
              key={t.id} className={'hx-radio' + (i === tpl ? ' hx-radio--on' : '')} aria-pressed={i === tpl}
              onClick={() => { setTpl(i); setVars([]) }}
              style={i === tpl ? { width: '100%', textAlign: 'left', cursor: 'pointer' } : { width: '100%', textAlign: 'left', cursor: 'pointer', background: 'transparent', color: 'var(--on-panel)', borderColor: 'var(--border-strong)' }}
            >
              <span className="hx-dot" style={i === tpl ? undefined : { borderColor: 'var(--on-panel)' }} />{t.name}
            </button>
          ))}
          {tplSel && (
            <div className="hx-card hx-card--cream" style={{ borderRadius: 16, boxShadow: 'none' }}>
              <span className="hx-cap">Preview</span>
              <span className="hx-lbl" style={{ fontWeight: 500 }}>{fillTemplate(tplSel.body, vars)}</span>
            </div>
          )}
          {Array.from({ length: need }, (_, k) => (
            <div className="hx-field" key={k}>
              <label htmlFor={`tv${k}`} style={{ color: 'var(--on-panel)' }}>Value {k + 1}</label>
              <input id={`tv${k}`} className="hx-input" value={vars[k] ?? ''} onChange={(e) => setVars((v) => { const n = [...v]; n[k] = e.target.value; return n })} />
            </div>
          ))}
          <button className="hx-btn hx-btn--primary" style={{ justifyContent: 'center' }}
            disabled={!conv || !canReply || busy || !tplSel || !varsOk} onClick={() => conv && tplSel && run(() => sendTemplate(conv.id, tplSel.id, vars.slice(0, need)))}>
            Send template
          </button>
        </aside>
      </div>
    </AppShell>
  )
}
