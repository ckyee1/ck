import { useState } from 'react'
import AdminLayout from '../components/AdminLayout'
import { TEMPLATE_STATES, addTemplate, fmtStamp, setTemplateState, syncTemplates, useAllTemplates, type TemplateState } from '../hooks'

const badge: Record<TemplateState, string> = { approved: 'hx-badge--won', pending: 'hx-badge--pend', rejected: 'hx-badge--plain', paused: 'hx-badge--plain' }

export default function AdminTemplates() {
  const { data, error, reload } = useAllTemplates()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const [lang, setLang] = useState('en')
  const [body, setBody] = useState('')
  const [state, setState] = useState<TemplateState>('pending')

  const sync = async () => {
    setBusy(true)
    const r = await syncTemplates()
    setBusy(false)
    setMsg(r.ok ? { ok: true, text: `Synced ${r.data.synced} templates from Meta.` } : { ok: false, text: r.error })
    reload()
  }
  const add = async () => {
    const e = await addTemplate({ name: name.trim(), language: lang.trim() || 'en', body: body.trim(), approval_state: state })
    setMsg({ ok: !e, text: e ?? 'Template added.' })
    if (!e) { setName(''); setBody('') }
    reload()
  }

  return (
    <AdminLayout>
      <div className="hx-col" style={{ flex: '1 1 760px', gap: 24 }}>
        <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
          <h1 className="hx-h1">Templates</h1>
          <button className="hx-btn hx-btn--primary" onClick={sync} disabled={busy}>{busy ? 'Syncing…' : 'Sync from Meta'}</button>
        </div>
        <span className="hx-cap">Agents can only send approved templates. Approval state comes from WhatsApp; set it by hand only while Meta is not connected.</span>
        {error && <div className="hx-banner hx-banner--err" role="alert">{error}</div>}
        {msg && <div className={'hx-banner' + (msg.ok ? '' : ' hx-banner--err')} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>}

        <section className="hx-col" style={{ gap: 8 }} aria-label="Templates">
          {(data ?? []).map((t) => (
            <div key={t.id} className="hx-card" style={{ boxShadow: 'none' }}>
              <div className="hx-rowf" style={{ justifyContent: 'space-between' }}>
                <span><strong>{t.name}</strong> <span className="hx-cap">{t.language} · {t.synced_at ? `synced ${fmtStamp(t.synced_at)}` : 'added by hand'}</span></span>
                <span className="hx-rowf">
                  <span className={'hx-badge ' + badge[t.approval_state]}>{t.approval_state}</span>
                  <select className="hx-input" aria-label={`State of ${t.name}`} value={t.approval_state} style={{ width: 130 }}
                    onChange={async (e) => { const er = await setTemplateState(t.id, e.target.value as TemplateState); setMsg({ ok: !er, text: er ?? 'State saved.' }); reload() }}>
                    {TEMPLATE_STATES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                </span>
              </div>
              <span className="hx-cap">{t.body}</span>
            </div>
          ))}
          {data?.length === 0 && <span className="hx-cap" role="status">No templates yet.</span>}
        </section>

        <section className="hx-card" aria-label="Add template">
          <h2 className="hx-h3">Add a template by hand</h2>
          <div className="hx-split" style={{ gap: 16 }}>
            <div className="hx-field" style={{ flex: '1 1 220px' }}><label htmlFor="tn">Name (as in Meta)</label><input id="tn" className="hx-input" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="hx-field" style={{ flex: '0 1 100px' }}><label htmlFor="tl">Language</label><input id="tl" className="hx-input" value={lang} onChange={(e) => setLang(e.target.value)} /></div>
            <div className="hx-field" style={{ flex: '0 1 140px' }}><label htmlFor="ts">State</label>
              <select id="ts" className="hx-input" value={state} onChange={(e) => setState(e.target.value as TemplateState)}>{TEMPLATE_STATES.map((s) => <option key={s}>{s}</option>)}</select>
            </div>
          </div>
          <div className="hx-field"><label htmlFor="tb">Text</label><textarea id="tb" className="hx-input" rows={3} value={body} onChange={(e) => setBody(e.target.value)} /></div>
          <div className="hx-rowf" style={{ justifyContent: 'flex-end' }}><button className="hx-btn hx-btn--ghost" onClick={add} disabled={!name.trim() || !body.trim()}>Add template</button></div>
        </section>
      </div>
    </AdminLayout>
  )
}
