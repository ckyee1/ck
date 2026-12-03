import { useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell'
import { useSearchHits } from '../hooks'

export default function Search() {
  const hits = useSearchHits()
  const [sel, setSel] = useState(hits[0].id)
  const [filesOnly, setFilesOnly] = useState(false)
  const shown = hits.filter((h) => !filesOnly || h.isFile)
  const cur = shown.find((h) => h.id === sel) ?? shown[0]
  return (
    <AppShell>
      <h1 className="hx-h1">Search</h1>
      <section className="hx-card" aria-label="Search filters">
        <div className="hx-split" style={{ gap: 16, alignItems: 'flex-end' }}>
          <div className="hx-field" style={{ flex: '2 1 280px' }}><label htmlFor="c">Customer or phone</label><input id="c" className="hx-input" defaultValue="Teratai Foods" /></div>
          <div className="hx-field" style={{ flex: '1 1 160px' }}><label htmlFor="f">From</label><input id="f" className="hx-input" defaultValue="01 Nov 2026" /></div>
          <div className="hx-field" style={{ flex: '1 1 160px' }}><label htmlFor="t">To</label><input id="t" className="hx-input" defaultValue="02 Dec 2026" /></div>
          <div className="hx-field" style={{ flex: '1 1 160px' }}>
            <label htmlFor="k">Type</label>
            <select id="k" className="hx-input" onChange={(e) => setFilesOnly(e.target.value === 'files')}>
              <option value="all">Messages and files</option><option value="files">Files only</option>
            </select>
          </div>
          <button className="hx-btn hx-btn--primary" style={{ justifyContent: 'center' }}>Search</button>
        </div>
      </section>

      <div className="hx-split">
        <section className="hx-col" style={{ flex: '1 1 560px' }} aria-label="Results">
          <div className="hx-rowf" style={{ justifyContent: 'space-between' }}><h2 className="hx-h3">{shown.length} results</h2><span className="hx-cap">Newest first</span></div>
          {shown.map((h) => (
            <Link key={h.id} to="/inbox/c1" onMouseEnter={() => setSel(h.id)} onFocus={() => setSel(h.id)}
              className={'hx-tr' + (h.id === cur.id ? ' hx-tr--on' : '')} style={{ ['--cols' as string]: '90px 1fr auto' }}>
              <span className="hx-cap">{h.when}</span>
              <span><strong>{h.title}</strong><br /><span className="hx-cap">{h.sub}</span></span>
              <span className="hx-lbl" style={h.id === cur.id ? undefined : { color: 'var(--green-text)' }}>Open in thread</span>
            </Link>
          ))}
        </section>

        <aside className="hx-panel" style={{ flex: '0 1 420px', minWidth: 300 }} aria-label="Preview">
          <div className="hx-rowf" style={{ justifyContent: 'space-between' }}><h2 className="hx-h3" style={{ color: 'var(--on-panel)' }}>{cur.title}</h2><span className="hx-cap">{cur.isFile ? '184 KB' : 'Message'}</span></div>
          {cur.isFile && (
            <div className="hx-slip" style={{ minHeight: 300 }} role="img" aria-label="Sample slip preview">
              <span style={{ fontWeight: 800 }}>Transfer successful</span><hr />
              <div className="hx-sw"><span>Amount</span><strong>RM 12,480.00</strong></div>
              <div className="hx-sw"><span>Reference</span><strong>TF-NOV-0412</strong></div>
            </div>
          )}
          <span className="hx-cap">Kept permanently. History is never edited or deleted before the retention date.</span>
          <Link className="hx-btn hx-btn--primary" to="/inbox/c1" style={{ justifyContent: 'center' }}>Open in thread</Link>
        </aside>
      </div>
    </AppShell>
  )
}
