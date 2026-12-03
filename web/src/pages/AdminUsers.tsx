import { useState } from 'react'
import AdminLayout from '../components/AdminLayout'
import { useAuth } from '../auth/AuthContext'
import { ROLE_LABEL, addQueue, fmtDay, inviteUser, setMember, updateUser, useUsers, type Role } from '../hooks'

const cols = '1.4fr 1.6fr 150px 90px 1.4fr'

export default function AdminUsers() {
  const { profile } = useAuth()
  const { data, error, reload } = useUsers()
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [role, setRole] = useState<Role>('agent')
  const [queueName, setQueueName] = useState('')
  const [busy, setBusy] = useState(false)

  const done = (e: string | null, ok = 'Saved.') => { setMsg({ ok: !e, text: e ?? ok }); reload() }
  const invite = async () => {
    setBusy(true)
    const r = await inviteUser(email, name, role)
    setBusy(false)
    if (r.ok) { setEmail(''); setName(''); done(null, 'Invite sent. The user is active with the chosen role once they set a password.') }
    else done(r.error)
  }

  return (
    <AdminLayout>
      <div className="hx-col" style={{ flex: '1 1 760px', gap: 24 }}>
        <h1 className="hx-h1">Users and roles</h1>
        {error && <div className="hx-banner hx-banner--err" role="alert">{error}</div>}
        {msg && <div className={'hx-banner' + (msg.ok ? '' : ' hx-banner--err')} role={msg.ok ? 'status' : 'alert'}>{msg.text}</div>}

        <section className="hx-card" aria-label="Add user">
          <h2 className="hx-h3">Add a user</h2>
          <div className="hx-split" style={{ gap: 16, alignItems: 'flex-end' }}>
            <div className="hx-field" style={{ flex: '1 1 220px' }}><label htmlFor="ie">Email</label><input id="ie" type="email" className="hx-input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="hx-field" style={{ flex: '1 1 160px' }}><label htmlFor="in">Name</label><input id="in" className="hx-input" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="hx-field" style={{ flex: '0 1 160px' }}>
              <label htmlFor="ir">Role</label>
              <select id="ir" className="hx-input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
              </select>
            </div>
            <button className="hx-btn hx-btn--primary" onClick={invite} disabled={busy || !email.trim()}>{busy ? 'Sending…' : 'Send invite'}</button>
          </div>
          <span className="hx-cap">They get an email to set a password. People who sign up on their own stay inactive until you activate them below.</span>
        </section>

        <section className="hx-col" style={{ gap: 8 }} aria-label="Users">
          <div className="hx-tr hx-tr--head" style={{ ['--cols' as string]: cols }}><span>Name</span><span>Email</span><span>Role</span><span>Active</span><span>Queues</span></div>
          {(data?.users ?? []).map((u) => {
            const self = u.user_id === profile?.user_id
            return (
              <div key={u.user_id} className="hx-tr" style={{ ['--cols' as string]: cols }}>
                <span><strong>{u.name || '—'}</strong>{self && <span className="hx-cap"> (you)</span>}<br /><span className="hx-cap">Since {fmtDay(u.created_at)}</span></span>
                <span>{u.email ?? '—'}</span>
                <select className="hx-input" aria-label={`Role of ${u.name}`} value={u.role} disabled={self} onChange={async (e) => done(await updateUser(u.user_id, { role: e.target.value as Role }))}>
                  {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select>
                <label className="hx-rowf" style={{ gap: 6 }}>
                  <input type="checkbox" checked={u.active} disabled={self} onChange={async (e) => done(await updateUser(u.user_id, { active: e.target.checked }), e.target.checked ? 'User activated.' : 'User deactivated. Their history stays.')} />
                  {u.active ? 'Yes' : 'No'}
                </label>
                <span className="hx-rowf" style={{ gap: 4, flexWrap: 'wrap' }}>
                  {(data?.queues ?? []).map((q) => {
                    const on = data!.members.some((m) => m.queue_id === q.id && m.user_id === u.user_id)
                    return <button key={q.id} className={'hx-chip' + (on ? ' hx-chip--on' : '')} aria-pressed={on} onClick={async () => done(await setMember(q.id, u.user_id, !on))}>{q.name}</button>
                  })}
                </span>
              </div>
            )
          })}
          <span className="hx-cap">Deactivating keeps all history. You cannot change your own role or status, and at least one admin must stay active.</span>
        </section>

        <section className="hx-card" aria-label="Queues">
          <h2 className="hx-h3">Queues</h2>
          <div className="hx-rowf">{(data?.queues ?? []).map((q) => <span key={q.id} className="hx-badge hx-badge--plain">{q.name}</span>)}</div>
          <div className="hx-rowf" style={{ alignItems: 'flex-end' }}>
            <div className="hx-field" style={{ width: 260 }}><label htmlFor="qn">New queue</label><input id="qn" className="hx-input" value={queueName} onChange={(e) => setQueueName(e.target.value)} /></div>
            <button className="hx-btn hx-btn--ghost" disabled={!queueName.trim()} onClick={async () => { const e = await addQueue(queueName); if (!e) setQueueName(''); done(e, 'Queue added.') }}>Add queue</button>
          </div>
        </section>
      </div>
    </AdminLayout>
  )
}
