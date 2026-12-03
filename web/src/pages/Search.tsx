import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell'
import { fmtDateTime, openMedia, useSearch, type SearchHit } from '../hooks'

const title = (h: SearchHit) => h.filename ?? h.body ?? `[${h.type}]`

export default function Search() {
  const { hits, loading, error, run } = useSearch()
  const [q, setQ] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [filesOnly, setFilesOnly] = useState(false)
  const [sel, setSel] = useState<string | null>(null)
  const cur = hits.find((h) => h.message_id === sel) ?? hits[0]

  const go = () => run({ q: q.trim(), from, to, filesOnly })
  useEffect(() => { go() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const submit = (e: FormEvent) => { e.preventDefault(); go() }
  const link = (h: SearchHit) => `/inbox/${h.conversation_id}?m=${h.message_id}`

  return (
    <AppShell>
      <h1 className="hx-h1">Search</h1>
      <form className="hx-card" onSubmit={submit} aria-label="Search filters">
        <div className="hx-split" style={{ gap: 16, alignItems: 'flex-end' }}>
          <div className="hx-field" style={{ flex: '2 1 280px' }}><label htmlFor="c">Customer, phone or message text</label><input id="c" className="hx-input" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <div className="hx-field" style={{ flex: '1 1 160px' }}><label htmlFor="f">From</label><input id="f" type="date" className="hx-input" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
          <div className="hx-field" style={{ flex: '1 1 160px' }}><label htmlFor="t">To</label><input id="t" type="date" className="hx-input" value={to} onChange={(e) => setTo(e.target.value)} /></div>
          <div className="hx-field" style={{ flex: '1 1 160px' }}>
            <label htmlFor="k">Type</label>
            <select id="k" className="hx-input" value={filesOnly ? 'files' : 'all'} onChange={(e) => setFilesOnly(e.target.value === 'files')}>
              <option value="all">Messages and files</option><option value="files">Files only</option>
            </select>
          </div>
          <button className="hx-btn hx-btn--primary" style={{ justifyContent: 'center' }}>Search</button>
        </div>
      </form>

      <div className="hx-split">
        <section className="hx-col" style={{ flex: '1 1 560px' }} aria-label="Results">
          <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
            <h2 className="hx-h3">{loading ? 'Searching…' : `${hits.length}${hits.length === 200 ? '+' : ''} results`}</h2>
            <span className="hx-cap">Newest first</span>
          </div>
          {error && <div className="hx-banner hx-banner--err" role="alert">{error}</div>}
          {!loading && !error && hits.length === 0 && <span className="hx-cap">Nothing found.</span>}
          {hits.map((h) => {
            const on = h.message_id === cur?.message_id
            return (
              <Link key={h.message_id} to={link(h)} onMouseEnter={() => setSel(h.message_id)} onFocus={() => setSel(h.message_id)}
                className={'hx-tr' + (on ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: '120px 1fr auto' }}>
                <span className="hx-cap">{fmtDateTime(h.created_at)}</span>
                <span><strong>{title(h)}</strong><br /><span className="hx-cap">{h.name} · {h.storage_path ? 'File' : 'Message'}</span></span>
                <span className="hx-lbl" style={on ? undefined : { color: 'var(--green-text)' }}>Open in thread</span>
              </Link>
            )
          })}
        </section>

        {cur && (
          <aside className="hx-panel" style={{ flex: '0 1 420px', minWidth: 300 }} aria-label="Preview">
            <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
              <h2 className="hx-h3" style={{ color: 'var(--on-panel)' }}>{title(cur)}</h2>
              <span className="hx-cap">{cur.size_bytes != null ? `${Math.max(1, Math.round(cur.size_bytes / 1024))} KB` : 'Message'}</span>
            </div>
            <span className="hx-cap">{cur.name} · {cur.phone} · {fmtDateTime(cur.created_at)}</span>
            {cur.storage_path && <button className="hx-btn hx-btn--ghost" style={{ justifyContent: 'center', color: 'var(--on-panel)', borderColor: 'var(--on-panel)' }} onClick={() => openMedia(cur.storage_path!)}>Open file</button>}
            <span className="hx-cap">Kept permanently. History is never edited or deleted before the retention date.</span>
            <Link className="hx-btn hx-btn--primary" to={link(cur)} style={{ justifyContent: 'center' }}>Open in thread</Link>
          </aside>
        )}
      </div>
    </AppShell>
  )
}
