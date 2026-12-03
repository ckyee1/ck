import { useState } from 'react'
import AdminLayout from '../components/AdminLayout'
import { ALERT_LABELS, DEFAULT_SILENCE, addHoliday, fmtBytes, fmtStamp, recordRestoreDrill, removeHoliday, sendTestAlert, setAlertEmail, setWebhookSilence, setWebhookWindow, updateStep, useAlerts, useHealth, useMigration, useSyncState, type StepState } from '../hooks'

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
  const al = useAlerts()
  const [email, setEmail] = useState<string | null>(null) // null = show the saved value
  const [aMsg, setAMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [aBusy, setABusy] = useState(false)
  const saveEmail = async () => {
    setABusy(true)
    const e = await setAlertEmail(email ?? al.data?.email ?? '')
    setABusy(false)
    setAMsg({ ok: !e, text: e ?? 'Saved.' })
    if (!e) { setEmail(null); al.reload() }
  }
  const sil = al.data?.silence ?? DEFAULT_SILENCE
  const [days, setDays] = useState<number[] | null>(null) // null = show the saved value
  const [wStart, setWStart] = useState<string | null>(null)
  const [wEnd, setWEnd] = useState<string | null>(null)
  const [hDay, setHDay] = useState('')
  const [hLabel, setHLabel] = useState('')
  const saveWindow = async () => {
    setABusy(true)
    const e = await setWebhookWindow(days ?? sil.days, wStart ?? sil.start, wEnd ?? sil.end)
    setABusy(false)
    setAMsg({ ok: !e, text: e ?? 'Working hours saved.' })
    if (!e) { setDays(null); setWStart(null); setWEnd(null); al.reload() }
  }
  const addHol = async () => {
    if (!hDay) return
    setABusy(true)
    const e = await addHoliday(hDay, hLabel)
    setABusy(false)
    setAMsg({ ok: !e, text: e ?? 'Holiday added.' })
    if (!e) { setHDay(''); setHLabel(''); al.reload() }
  }
  const delHol = async (d: string) => { setABusy(true); const e = await removeHoliday(d); setABusy(false); if (e) setAMsg({ ok: false, text: e }); al.reload() }
  const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const saveSilence = async (enabled: boolean, hours: number) => {
    setABusy(true)
    const e = await setWebhookSilence(enabled, hours)
    setABusy(false)
    setAMsg({ ok: !e, text: e ?? 'Saved.' })
    al.reload()
  }
  const testEmail = async () => {
    setABusy(true)
    const r = await sendTestAlert()
    setABusy(false)
    setAMsg(r.ok ? { ok: true, text: 'Test email sent. Check the inbox (and spam).' } : { ok: false, text: r.error })
  }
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
        {(al.data?.open ?? []).map((a) => (
          <div key={a.id} className="hx-banner hx-banner--err" role="alert">
            <strong>{ALERT_LABELS[a.kind] ?? a.kind}.</strong> {a.detail} Since {fmtStamp(a.first_seen)}.
          </div>
        ))}
        <section className="hx-card" aria-label="Alert email">
          <h2 className="hx-h3">Failure alerts by email</h2>
          <span className="hx-cap">Checked every 10 minutes. A problem is emailed when it starts, again every 6 hours while it lasts, and once when it clears.</span>
          <div className="hx-rowf" style={{ alignItems: 'flex-end' }}>
            <div className="hx-field" style={{ flex: '1 1 280px' }}>
              <label htmlFor="ae">Send alerts to</label>
              <input id="ae" type="email" className="hx-input" placeholder="support@example.com" value={email ?? al.data?.email ?? ''} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <button className="hx-btn hx-btn--ghost" onClick={saveEmail} disabled={aBusy}>Save</button>
            <button className="hx-btn hx-btn--ghost" onClick={testEmail} disabled={aBusy || !(al.data?.email)}>Send test email</button>
          </div>
          <div className="hx-rowf" style={{ alignItems: 'flex-end' }}>
            <div className="hx-field" style={{ width: 220 }}>
              <label htmlFor="sh">Silent if no message for</label>
              <select id="sh" className="hx-input" value={sil.hours} onChange={(e) => saveSilence(sil.enabled, Number(e.target.value))} disabled={aBusy}>
                {[1, 2, 3, 4, 6].map((h) => <option key={h} value={h}>{h} hour{h === 1 ? '' : 's'}</option>)}
              </select>
            </div>
            <button className="hx-btn hx-btn--ghost" onClick={() => saveSilence(!sil.enabled, sil.hours)} disabled={aBusy}>{sil.enabled ? 'Turn off silent-webhook alert' : 'Turn on silent-webhook alert'}</button>
          </div>
          <span className="hx-cap">{sil.enabled ? 'Active during the working hours below (Malaysia time), except on holidays.' : 'Off. Turn it on after the production number is live, or it will fire on a quiet test number.'}</span>
          <div className="hx-rowf" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }} role="group" aria-label="Working hours">
            {DAY_NAMES.map((n, k) => {
              const d = k + 1
              const on = (days ?? sil.days).includes(d)
              return (
                <label key={n} className="hx-cap" style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input type="checkbox" checked={on} onChange={() => setDays(on ? (days ?? sil.days).filter((x) => x !== d) : [...(days ?? sil.days), d])} />{n}
                </label>
              )
            })}
            <div className="hx-field" style={{ width: 120 }}><label htmlFor="ws">From</label><input id="ws" type="time" className="hx-input" value={wStart ?? sil.start} onChange={(e) => setWStart(e.target.value)} /></div>
            <div className="hx-field" style={{ width: 120 }}><label htmlFor="we">To</label><input id="we" type="time" className="hx-input" value={wEnd ?? sil.end} onChange={(e) => setWEnd(e.target.value)} /></div>
            <button className="hx-btn hx-btn--ghost" onClick={saveWindow} disabled={aBusy}>Save hours</button>
          </div>
          <div className="hx-col" style={{ gap: 8 }} aria-label="Holidays">
            <span className="hx-lbl">Holidays (no silent-webhook alert)</span>
            <div className="hx-rowf" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
              <div className="hx-field" style={{ width: 170 }}><label htmlFor="hd">Date</label><input id="hd" type="date" className="hx-input" value={hDay} onChange={(e) => setHDay(e.target.value)} /></div>
              <div className="hx-field" style={{ flex: '1 1 200px' }}><label htmlFor="hl">Name</label><input id="hl" className="hx-input" placeholder="e.g. Hari Raya" value={hLabel} onChange={(e) => setHLabel(e.target.value)} /></div>
              <button className="hx-btn hx-btn--ghost" onClick={addHol} disabled={aBusy || !hDay}>Add holiday</button>
            </div>
            {(al.data?.holidays ?? []).map((h) => (
              <div key={h.day} className="hx-rowf" style={{ justifyContent: 'space-between' }}>
                <span>{h.day} · {h.label || 'Holiday'}</span>
                <button className="hx-chip" onClick={() => delHol(h.day)} disabled={aBusy} aria-label={`Remove ${h.day}`}>Remove</button>
              </div>
            ))}
            {(al.data?.holidays ?? []).length === 0 && <span className="hx-cap">No upcoming holidays added. Public holidays are not filled in for you: dates differ by state and some move each year.</span>}
          </div>
          {aMsg && <div className={'hx-banner' + (aMsg.ok ? '' : ' hx-banner--err')} role={aMsg.ok ? 'status' : 'alert'}>{aMsg.text}</div>}
          {!al.data?.email && <span className="hx-cap">No address saved: problems still show here, but nobody is emailed.</span>}
        </section>
        <div className="hx-split" style={{ gap: 16 }}>
          <Card title="WhatsApp connection" t={webhook[0]} lines={webhook[1].filter(Boolean)} />
          <Card title="M3 sync" t={m3t[0]} lines={m3t[1].filter(Boolean)} />
          <Card title="OCR" t={ocr[0]} lines={ocr[1]} />
        </div>
        <div className="hx-split" style={{ gap: 16 }}>
          <div style={{ flex: '1 1 300px' }}>
            <Card title="Backup" t={al.data?.drill ? 'ok' : 'warn'} label={al.data?.drill ? `Restore tested ${fmtStamp(al.data.drill.at)}` : 'No restore test recorded'}
              lines={['Backup status is not visible from this app. Supabase dashboard → Database → Backups shows the last good backup.', 'After you restore a backup into a scratch project and check it, record it here. An alert fires if the last test is over 90 days old.']} />
            <button className="hx-btn" disabled={aBusy} style={{ marginTop: 8 }} onClick={async () => {
              const note = window.prompt('Note (optional), e.g. which backup was restored')
              if (note === null) return // Cancel records nothing
              setABusy(true)
              const e = await recordRestoreDrill(note)
              setABusy(false)
              setAMsg({ ok: !e, text: e ?? 'Restore test recorded.' })
              al.reload()
            }}>Record restore test</button>
          </div>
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
