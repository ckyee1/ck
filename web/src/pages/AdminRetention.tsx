import { useEffect, useState } from 'react'
import AdminLayout from '../components/AdminLayout'
import { eraseSubject, findContacts, fmtBytes, fmtDay, fmtStamp, runPurge, setPurgeSchedule, setRetentionYears, subjectPreview, useRetention, type SubjectPreview } from '../hooks'

const cols = '170px 1fr 1fr 1fr'
// UTC hour -> local clock time, e.g. 19 -> "03:00" in Malaysia.
const myHour = (h: number) => { const d = new Date(); d.setUTCHours(h, 0, 0, 0); return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }

export default function AdminRetention() {
  const { data, error, reload } = useRetention()
  const [years, setYears] = useState('')
  const [confirm, setConfirm] = useState('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const p = data?.preview

  useEffect(() => { if (p) setYears(p.years != null ? String(p.years) : '') }, [p?.years]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    const n = years.trim() === '' ? null : Number(years)
    if (n !== null && (!Number.isInteger(n) || n < 1 || n > 50)) { setMsg({ ok: false, text: 'Enter a whole number of years from 1 to 50.' }); return }
    const e = await setRetentionYears(n)
    setMsg({ ok: !e, text: e ?? (n === null ? 'Retention period cleared. Nothing will be purged.' : `Retention set to ${n} years.`) })
    setConfirm(''); reload()
  }
  const purge = async () => {
    setBusy(true)
    const r = await runPurge(confirm)
    setBusy(false)
    setConfirm('')
    setMsg(r.ok
      ? { ok: true, text: `Purged ${r.data.messages} messages and ${r.data.files} files.${r.data.more ? ' More remain: run it again.' : ''}` }
      : { ok: false, text: r.error })
    reload()
  }
  const sch = data?.schedule ?? { enabled: false, hour_utc: 19 }
  const [hour, setHour] = useState('19')
  useEffect(() => { setHour(String(sch.hour_utc)) }, [sch.hour_utc])
  const saveSchedule = async (enabled: boolean) => {
    if (!/^\d+$/.test(hour) || Number(hour) > 23) { setMsg({ ok: false, text: 'Hour must be a whole number from 0 to 23.' }); return }
    setBusy(true)
    const e = await setPurgeSchedule(enabled, Number(hour))
    setBusy(false)
    setMsg({ ok: !e, text: e ?? (enabled ? 'Automatic purge saved.' : 'Automatic purge is off.') })
    reload()
  }
  const [eq, setEq] = useState('')
  const [ec, setEc] = useState('')
  const [found, setFound] = useState<{ id: string; phone: string; wa_name: string | null }[]>([])
  const [target, setTarget] = useState<string | null>(null)
  const [sub, setSub] = useState<SubjectPreview | null>(null)
  const lookup = async () => {
    setSub(null); setTarget(null)
    try {
      const r = await findContacts(eq.trim())
      setFound(r)
      setMsg(r.length === 0 ? { ok: false, text: 'No contact matches that number.' } : null)
    } catch (e) { setMsg({ ok: false, text: String((e as Error).message) }) } }
  const pick = async (id: string) => {
    try { setSub(await subjectPreview(id)); setTarget(id); setEc(''); setFound([]) } catch (e) { setMsg({ ok: false, text: String((e as Error).message) }) }
  }
  const erase = async () => {
    if (!target || !sub) return
    setBusy(true)
    const r = await eraseSubject(target, ec)
    setBusy(false)
    setMsg(r.ok ? { ok: true, text: `Erased ${r.data.messages} messages and ${r.data.files} files for ${sub.phone}.` } : { ok: false, text: r.error })
    if (r.ok) { setSub(null); setTarget(null); setEq(''); setEc('') }
  }
  const due = !!p && p.years != null && (p.messages > 0 || p.files > 0)

  return (
    <AdminLayout>
      <div className="hx-col" style={{ flex: '1 1 760px', gap: 24 }}>
        <h1 className="hx-h1">Retention</h1>
        {error && <div className="hx-banner hx-banner--err" role="alert">{error}</div>}
        {msg && <div className={'hx-banner' + (msg.ok ? '' : ' hx-banner--err')} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>}

        <section className="hx-card" aria-label="Retention period">
          <h2 className="hx-h3">Retention period</h2>
          <div className="hx-split" style={{ gap: 16, alignItems: 'flex-end' }}>
            <div className="hx-field" style={{ flex: '0 1 200px' }}><label htmlFor="n">Keep history for (years)</label><input id="n" className="hx-input" inputMode="numeric" placeholder="N not decided" value={years} onChange={(e) => setYears(e.target.value)} /></div>
            <button className="hx-btn hx-btn--ghost" onClick={save}>Save period</button>
            <span className="hx-cap" style={{ flex: '1 1 300px' }}>
              {p?.years == null ? 'Period not set yet. Nothing is purged until an admin sets it and confirms.' : `Anything older than ${fmtDay(p.cutoff)} is due for purge.`}
            </span>
          </div>
          <div className="hx-split" style={{ gap: 16 }}>
            <div className="hx-stat hx-stat--cream" style={{ flex: '1 1 200px' }}><div className="hx-stat__n">{p?.messages ?? 0}</div><div className="hx-stat__l">Messages due for purge</div></div>
            <div className="hx-stat" style={{ flex: '1 1 200px', border: '1px solid var(--border)' }}><div className="hx-stat__n">{p?.files ?? 0}</div><div className="hx-stat__l">Files due ({fmtBytes(p?.bytes ?? 0)})</div></div>
            <div className="hx-card" style={{ flex: '2 1 320px', boxShadow: 'none' }}>
              <span className="hx-lbl">{sch.enabled ? `Automatic purge daily at ${myHour(sch.hour_utc)} (your time)` : 'Automatic purge is off'}</span>
              <span className="hx-cap">Payment proofs still new or in review are never purged{p && p.blocked > 0 ? ` (${p.blocked} messages held back for that reason)` : ''}.</span>
            </div>
          </div>
          <div className="hx-banner hx-banner--err" role="note">Purge deletes messages, files and the proofs attached to them. It cannot be undone, and the action is logged.</div>
          <div className="hx-rowf" style={{ alignItems: 'flex-end' }}>
            <div className="hx-field" style={{ width: 260 }}><label htmlFor="pc">Type PURGE to confirm</label><input id="pc" className="hx-input" autoComplete="off" value={confirm} onChange={(e) => setConfirm(e.target.value)} disabled={!due} /></div>
            <button className="hx-btn hx-btn--primary" onClick={purge} disabled={!due || confirm !== 'PURGE' || busy}>{busy ? 'Purging…' : 'Purge now'}</button>
          </div>
        </section>

        <section className="hx-card" aria-label="Automatic purge">
          <h2 className="hx-h3">Automatic purge</h2>
          <div className="hx-banner hx-banner--err" role="note">When on, messages and files past the retention period are deleted every day without anyone pressing a button. Deleted history cannot be recovered. Each run that deletes something appears in the purge log.</div>
          <div className="hx-rowf" style={{ alignItems: 'flex-end' }}>
            <div className="hx-field" style={{ width: 200 }}>
              <label htmlFor="sh">Run at (UTC hour)</label>
              <input id="sh" className="hx-input" inputMode="numeric" value={hour} onChange={(e) => setHour(e.target.value)} />
            </div>
            <span className="hx-cap">{/^\d+$/.test(hour) && Number(hour) < 24 ? `= ${myHour(Number(hour))} your time` : 'Enter 0 to 23'}</span>
            <button className="hx-btn hx-btn--ghost" onClick={() => saveSchedule(!sch.enabled)} disabled={busy}>{sch.enabled ? 'Turn off' : 'Turn on'}</button>
            {sch.enabled && <button className="hx-btn hx-btn--ghost" onClick={() => saveSchedule(true)} disabled={busy}>Save time</button>}
          </div>
          <span className="hx-cap">Needs the PURGE_CRON_SECRET function secret to be set (see docs/phase-10-setup.md). Without it the daily run is refused and nothing is deleted.</span>
        </section>

        <section className="hx-card" aria-label="Erase one contact">
          <h2 className="hx-h3">Erase one contact (data-subject request)</h2>
          <span className="hx-cap">Deletes every message, file and proof for one phone number, and the raw webhook records. Refused if the contact has verified payment proofs.</span>
          <div className="hx-rowf" style={{ alignItems: 'flex-end' }}>
            <div className="hx-field" style={{ width: 260 }}><label htmlFor="ep">Phone number</label><input id="ep" className="hx-input" value={eq} onChange={(e) => setEq(e.target.value)} /></div>
            <button className="hx-btn hx-btn--ghost" onClick={lookup} disabled={eq.trim().length < 4}>Find</button>
          </div>
          {found.map((c) => <button key={c.id} className="hx-chip" style={{ textAlign: 'left' }} onClick={() => pick(c.id)}>{c.phone}{c.wa_name ? ` · ${c.wa_name}` : ''}</button>)}
          {sub && target && (
            <>
              <div className="hx-banner hx-banner--err" role="note">
                {sub.phone}: {sub.messages} messages, {sub.files} files{sub.verified_proofs > 0 ? `, ${sub.verified_proofs} verified proofs, so erasure will be refused` : ''}. This cannot be undone.
              </div>
              <div className="hx-rowf" style={{ alignItems: 'flex-end' }}>
                <div className="hx-field" style={{ width: 260 }}><label htmlFor="ec">Type the phone number to confirm</label><input id="ec" className="hx-input" autoComplete="off" value={ec} onChange={(e) => setEc(e.target.value)} /></div>
                <button className="hx-btn hx-btn--primary" onClick={erase} disabled={ec !== sub.phone || busy}>{busy ? 'Erasing…' : 'Erase now'}</button>
              </div>
            </>
          )}
        </section>

        <section className="hx-col" style={{ gap: 8 }} aria-label="Purge log">
          <h2 className="hx-h3">Purge log</h2>
          <div className="hx-tr hx-tr--head" style={{ ['--cols' as string]: cols }}><span>When</span><span>Run by</span><span>Messages</span><span>Files</span></div>
          {(data?.log ?? []).map((r) => (
            <div key={r.id} className="hx-tr" style={{ ['--cols' as string]: cols }}>
              <span>{fmtStamp(r.ran_at)}</span><span>{(r.actor && data?.names.get(r.actor)) || '—'}</span><span>{r.messages_deleted}</span><span>{r.files_deleted}</span>
            </div>
          ))}
          {data?.log.length === 0 && <span className="hx-cap" role="status">Purge log is empty.</span>}
        </section>
      </div>
    </AdminLayout>
  )
}
