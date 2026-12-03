import { Navigate, Outlet } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth, type Role } from './AuthContext'

function Screen({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="hx-app" style={{ minHeight: '100vh', justifyContent: 'center', alignItems: 'center' }}>
      <div className="hx-card" style={{ maxWidth: 480, padding: 32, gap: 12 }}>
        <h1 className="hx-h2">{title}</h1>
        {children}
      </div>
    </div>
  )
}

export default function RequireAuth({ role }: { role?: Role }) {
  const { session, profile, loading, signOut } = useAuth()

  if (!supabase)
    return <Screen title="Not configured"><span className="hx-cap">Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (see web/.env.example), then rebuild.</span></Screen>
  if (loading) return <Screen title="Loading…"><span className="hx-cap">Checking your session.</span></Screen>
  if (!session) return <Navigate to="/login" replace />
  if (!profile?.active)
    return (
      <Screen title="Waiting for approval">
        <span className="hx-cap">Your account is created but not active yet. Ask an admin to activate it.</span>
        <button className="hx-btn hx-btn--ghost" style={{ alignSelf: 'flex-start' }} onClick={signOut}>Sign out</button>
      </Screen>
    )
  if (role && profile.role !== role) return <Navigate to="/inbox" replace />
  return <Outlet />
}
