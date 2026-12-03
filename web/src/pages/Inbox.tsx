import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AppShell from '../components/AppShell'
import { useConversations, useTemplates, useThread } from '../hooks'

const labels = { sending: 'Sending…', sent: 'Sent', read: 'Read', failed: 'Failed to send', in: '' } as const
const buckets = [
  ['mine', 'Mine'],
  ['queue', 'Finance queue'],
  ['unassigned', 'Unassigned'],
] as const

export default function Inbox() {
  const { convId } = useParams()
  const convs = useConversations()
  const templates = useTemplates()
  const conv = convs.find((c) => c.id === convId) ?? convs[0]
  const { messages, send, retry } = useThread(conv.id)
  const [bucket, setBucket] = useState<'mine' | 'queue' | 'unassigned'>('mine')
  const [windowOpen, setWindowOpen] = useState(true)
  const [draft, setDraft] = useState('')
  const [tpl, setTpl] = useState(0)

  const doSend = () => {
    const t = draft.trim()
    if (!t || !windowOpen) return
    send(t)
    setDraft('')
  }

  return (
    <AppShell>
      <div className="hx-split">
        <section className="hx-col" style={{ flex: '0 0 400px', minWidth: 320 }} aria-label="Conversations">
          <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
            <h1 className="hx-h2">Inbox</h1>
            <span className="hx-cap">{convs.length} open</span>
          </div>
          <div className="hx-rowf">
            {buckets.map(([k, l]) => (
              <button key={k} className={'hx-chip' + (bucket === k ? ' hx-chip--on' : '')} onClick={() => setBucket(k)}>
                {l} · {convs.filter((c) => c.bucket === k).length}
              </button>
            ))}
          </div>
          <div className="hx-col" style={{ gap: 8 }}>
            {convs.filter((c) => c.bucket === bucket).map((c) => (
              <Link key={c.id} to={`/inbox/${c.id}`} className={'hx-tr' + (c.id === conv.id ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: '40px 1fr auto' }}>
                <span className="hx-avatar" aria-hidden="true">{c.initials}</span>
                <span><strong>{c.name}</strong><br /><span className="hx-cap">{c.preview}</span></span>
                <span style={{ textAlign: 'right' }}>
                  <span className="hx-cap">{c.time}</span><br />
                  {c.tag ? <span className={'hx-badge ' + c.tag.cls}>{c.tag.label}</span> : <span className="hx-cap">{c.assignee}</span>}
                </span>
              </Link>
            ))}
          </div>
        </section>

        <section className="hx-card" style={{ flex: '1 1 520px', minWidth: 0, padding: 24, gap: 16 }} aria-label="Conversation thread">
          <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
            <div className="hx-rowf">
              <span className="hx-avatar" aria-hidden="true">{conv.initials}</span>
              <div>
                <h2 className="hx-h3">{conv.name}</h2>
                <span className="hx-cap">{conv.phone} · {conv.account ? `Account ${conv.account}` : 'Not linked'} · {conv.bucket === 'mine' ? 'Assigned to you' : conv.assignee ?? 'Unassigned'}</span>
              </div>
            </div>
            <div className="hx-rowf">
              {conv.account
                ? <Link className="hx-btn hx-btn--ghost" to="/customers/tf-0412">Customer record</Link>
                : <Link className="hx-btn hx-btn--ghost" to={`/link/${conv.id}`}>Link to account</Link>}
              <Link className="hx-btn hx-btn--primary" to="/proofs/p1">Review proof</Link>
            </div>
          </div>

          <div className={'hx-banner' + (windowOpen ? ' hx-banner--ok' : '')} role="status">
            <span style={{ flex: 1 }}>
              {windowOpen ? 'Reply window open · 21 h 14 m left. Free text allowed.' : 'Reply window closed 3 h ago. Free text is blocked. Send an approved template.'}
            </span>
            <button className="hx-chip" onClick={() => setWindowOpen(!windowOpen)} style={{ background: 'var(--surface)', color: 'var(--ink)' }}>
              {windowOpen ? 'Preview closed window' : 'Back to open window'}
            </button>
          </div>

          <div className="hx-col" style={{ gap: 12, padding: '8px 0' }} role="log" aria-live="polite" aria-label="Messages">
            <span className="hx-cap" style={{ alignSelf: 'center' }}>Today</span>
            {messages.length === 0 && <span className="hx-cap" style={{ alignSelf: 'center' }}>No messages yet (mock data).</span>}
            {messages.map((m) => (
              <div key={m.id} className={'hx-bub ' + (m.dir === 'in' ? 'hx-bub--in' : 'hx-bub--out')}>
                {m.kind === 'file' && (
                  <span className="hx-file">
                    <span className="hx-lbl">Payment slip.pdf</span><span className="hx-cap">184 KB</span>
                    <Link to="/proofs/p1" className="hx-lbl" style={{ color: 'var(--green-text)' }}>Open</Link>
                  </span>
                )}
                {m.kind === 'text' && <span>{m.text}</span>}
                <span className="hx-cap">
                  {[m.time, labels[m.status], m.extra].filter(Boolean).join(' · ')}
                  {m.status === 'failed' && (
                    <> · <button onClick={() => retry(m.id)} style={{ background: 'none', border: 0, padding: 0, font: 'inherit', textDecoration: 'underline', cursor: 'pointer', color: 'inherit' }}>Retry</button></>
                  )}
                </span>
              </div>
            ))}
          </div>

          <div className="hx-col" style={{ gap: 8 }}>
            <label className="hx-lbl" htmlFor="reply">Reply</label>
            <textarea
              id="reply" className="hx-input" rows={3}
              placeholder={windowOpen ? 'Type a message' : 'Window closed. Send a template instead.'}
              value={draft} disabled={!windowOpen}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); doSend() } }}
            />
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
              <span className="hx-cap">Enter to send · Shift+Enter for a new line</span>
              <div className="hx-rowf">
                <button className="hx-btn hx-btn--ghost" disabled={!windowOpen} onClick={() => setDraft(templates[tpl].text)}>Use template</button>
                <button className="hx-btn hx-btn--primary" disabled={!windowOpen || !draft.trim()} onClick={doSend}>Send</button>
              </div>
            </div>
          </div>
        </section>

        <aside className="hx-panel" style={{ flex: '0 0 340px', minWidth: 300 }} aria-label="Template picker">
          <h2 className="hx-h3" style={{ color: 'var(--on-panel)' }}>Approved templates</h2>
          <p className="hx-cap" style={{ margin: 0 }}>After 24 h free text is blocked. Pick an approved template. Use the toggle above the thread to see that state.</p>
          {templates.map((t, i) => (
            <button
              key={t.label} className={'hx-radio' + (i === tpl ? ' hx-radio--on' : '')} aria-pressed={i === tpl}
              onClick={() => setTpl(i)}
              style={i === tpl ? { width: '100%', textAlign: 'left', cursor: 'pointer' } : { width: '100%', textAlign: 'left', cursor: 'pointer', background: 'transparent', color: 'var(--on-panel)', borderColor: 'var(--border-strong)' }}
            >
              <span className="hx-dot" style={i === tpl ? undefined : { borderColor: 'var(--on-panel)' }} />{t.label}
            </button>
          ))}
          <div className="hx-card hx-card--cream" style={{ borderRadius: 16, boxShadow: 'none' }}>
            <span className="hx-cap">Preview</span>
            <span className="hx-lbl" style={{ fontWeight: 500 }}>{templates[tpl].text}</span>
          </div>
          <button className="hx-btn hx-btn--primary" style={{ justifyContent: 'center' }} onClick={() => send(templates[tpl].text, 'Template: ' + templates[tpl].label)}>
            Send template
          </button>
        </aside>
      </div>
    </AppShell>
  )
}
