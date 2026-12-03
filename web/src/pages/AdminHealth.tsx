import { useState } from 'react'
import AdminLayout from '../components/AdminLayout'
import { fmtBytes, fmtStamp, updateStep, useHealth, useMigration, useSyncState, type StepState } from '../hooks'

type Tone = 'ok' | 'warn' | 'bad' | 'idle'
const tone: Record<Tone, { cls: string; label: string }> = {
  ok: { cls: 'hx-ok', label: 'Healthy' }, warn: { cls: 'hx-badge hx-badge--pend', label: 'Warning' },
  bad: { cls: 'hx-bad', label: 'Down' }, idle: { cls: 'hx-badge hx-badge--plain', label: 'No data yet' },
}
const hoursSince = (iso: string) => (Date.now() - Date.parse(iso)) / 3600e3

function Card({ title, t, label, lines, grow = '1 1 260px' }: { title: string; t: Tone; label?: string; lines: string[]; grow?: string }) {
  return (
    <div className="hx-card" style={{ flex: grow }}>
      <span className="hx-lbl">{title}</span>
      <span className={tone[t].cls} style={t === 'warn' || t === 'idle' ? { alignSelf: 'flex-start' } : undefined}>{label ?? tone[t].label}</span>
      {lines.map((l) => <span key={l} className="hx-cap">{l}</span>)}
    </div>
  )
}

export default function AdminHealth() {
  const h = useHealth()
  const sync = useSyncState()
  const steps = useMigration()
  const [msg, setMsg] = useState<string | null>(null)
  const s = h.data
  const m3 = sync.data
  const doneN = (steps.data ?? []).filter((x) => x.state === 'done').length

  const webhook: [Tone, string[]] = !s ? ['idle', []]
    : s.webhook_failed > 0 ? ['warn', [`${s.webhook_failed} events failed to process. Raw payloads are kept; nothing is lost.`, s.webhook_last ? `Last event ${fmtStamp(s.webhook_last)}` : '']]
    : s.webhook_last ? ['ok', [`Last event ${fmtStamp(s.webhook_last)}`]] : ['idle', ['No WhatsApp event received yet.']]
  const m3t: [Tone, string[]] = !m3 || !m3.last ? ['idle', ['No M3 import yet.']]
    : m3.last.status === 'failed' ? ['bad', [`Last import failed: ${m3.last.error ?? 'unknown error'}`, m3.lastOkAt ? `Last success ${fmtStamp(m3.lastOkAt)}` : 'Never succeeded']]
    : m3.lastOkAt && hoursSince(m3.lastOkAt) >= m3.staleHours ? ['warn', [`Last success ${fmtStamp(m3.lastOkAt)}, over ${m3.staleHours} h ago.`]]
    : ['ok', [m3.lastOkAt ? `Last import ${fmtStamp(m3.lastOkAt)}` : '']]
  const ocr: [Tone, string[]] = !s ? ['idle', []]
    : s.ocr_failed_24h > 0 || s.ocr_waiting > 0 ? ['warn', [`${s.ocr_failed_24h} failed in the last 24 h, ${s.ocr_waiting} waiting over 10 min.`, 'Agents can still enter values by hand.']]
    : ['ok', ['No OCR failures in the last 24 h.']]

  const setStep = async (n: number, patch: { state?: StepState; note?: string }) => { const e = await updateStep(n, patch); setMsg(e); steps.reload() }

  return (
    <AdminLayout>
      <div className="hx-col" style={{ flex: '1 1 640px', gap: 24 }}>
        <h1 className="hx-h1">System health</h1>
        {h.error && <div className="hx-banner hx-banner--err" role="alert">{h.error}</div>}
        {webhook[0] === 'warn' && <div className="hx-banner hx-banner--err" role="alert">WhatsApp events are failing to process. Meta retries, and raw payloads are stored, so nothing is lost once this is fixed.</div>}
        <div className="hx-split" style={{ gap: 16 }}>
          <Card title="WhatsApp connection" t={webhook[0]} lines={webhook[1].filter(Boolean)} />
          <Card title="M3 sync" t={m3t[0]} lines={m3t[1].filter(Boolean)} />
          <Card title="OCR" t={ocr[0]} lines={ocr[1]} />
        </div>
        <div className="hx-split" style={{ gap: 16 }}>
          <Card title="Backup" t="warn" label="Check dashboard" lines={['Backups are not visible from this app.', 'Supabase dashboard → Database → Backups shows the last good backup. Run a restore drill before go-live.']} />
          <Card grow="2 1 400px" title="File storage" t={s ? 'ok' : 'idle'} label={s ? fmtBytes(s.bytes) : undefined}
            lines={[s ? `${s.files} files stored. Capacity depends on your Supabase plan.` : '', s?.last_purge ? `Last purge ${fmtStamp(s.last_purge)}` : 'No purge run yet.'].filter(Boolean)} />
        </div>
      </div>

      <aside className="hx-panel" style={{ flex: '0 1 400px', minWidth: 300 }} aria-label="Number migration">
        <h2 className="hx-h3" style={{ color: 'var(--on-panel)' }}>Number migration</h2>
        <span className="hx-cap">One-time. {doneN} of {steps.data?.length ?? 0} done.</span>
        <div className="hx-banner">After migration the WhatsApp Business app can no longer use this number.</div>
        {msg && <div className="hx-banner hx-banner--err" role="alert">{msg}</div>}
        {(steps.data ?? []).map((st) => (
          <div key={st.n} className="hx-step">
            <span className={'hx-step__n' + (st.state === 'done' ? ' hx-step__n--done' : st.state === 'warn' ? ' hx-step__n--warn' : '')} aria-hidden="true" style={st.state === 'todo' ? { border: '1px solid var(--border-strong)' } : undefined}>{st.n}</span>
            <div className="hx-col" style={{ gap: 4, flex: 1 }}>
              <strong>{st.title}</strong>
              <input className="hx-input" aria-label={`Note for ${st.title}`} defaultValue={st.note ?? ''} onBlur={(e) => e.target.value !== (st.note ?? '') && setStep(st.n, { note: e.target.value })} />
              <select className="hx-input" aria-label={`State of ${st.title}`} value={st.state} onChange={(e) => setStep(st.n, { state: e.target.value as StepState })}>
                <option value="todo">To do</option><option value="warn">Needs attention</option><option value="done">Done</option>
              </select>
            </div>
          </div>
        ))}
      </aside>
    </AdminLayout>
  )
}
