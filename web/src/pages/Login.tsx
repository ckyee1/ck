import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { supabase } from '../lib/supabase'

export default function Login() {
  const { session, signIn } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  if (session) return <Navigate to="/inbox" replace />

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(await signIn(email.trim(), password))
    setBusy(false)
  }

  return (
    <div className="hx-app" style={{ minHeight: '100vh', justifyContent: 'center', alignItems: 'center' }}>
      <form className="hx-card" onSubmit={submit} style={{ width: '100%', maxWidth: 400, padding: 32, gap: 16 }}>
        <div className="hx-brand"><span className="hx-logo" />Finance CRM</div>
        <h1 className="hx-h2">Sign in</h1>
        {!supabase && <div className="hx-banner hx-banner--err" role="alert">Supabase is not configured. See web/.env.example.</div>}
        {error && <div className="hx-banner hx-banner--err" role="alert">{error}</div>}
        <div className="hx-field"><label htmlFor="email">Email</label><input id="email" type="email" autoComplete="username" required className="hx-input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div className="hx-field"><label htmlFor="pw">Password</label><input id="pw" type="password" autoComplete="current-password" required className="hx-input" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        <button className="hx-btn hx-btn--primary" style={{ justifyContent: 'center' }} disabled={busy || !supabase}>{busy ? 'Signing in…' : 'Sign in'}</button>
        <span className="hx-cap">Accounts are created by an admin.</span>
      </form>
    </div>
  )
}
