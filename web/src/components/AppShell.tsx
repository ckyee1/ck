import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'

const items: { label: string; to: string; prefixes: string[]; admin?: boolean }[] = [
  { label: 'Inbox', to: '/inbox', prefixes: ['/inbox', '/link'] },
  { label: 'Proofs', to: '/proofs', prefixes: ['/proofs'] },
  { label: 'Customers', to: '/customers/tf-0412', prefixes: ['/customers'] },
  { label: 'Search', to: '/search', prefixes: ['/search'] },
  { label: 'Admin', to: '/admin/health', prefixes: ['/admin'], admin: true },
]

const initialsOf = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?'

export default function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation()
  const { profile, signOut } = useAuth()
  const name = profile?.name ?? ''
  return (
    <div className="hx-app">
      <header className="hx-top">
        <Link to="/inbox" className="hx-brand" style={{ textDecoration: 'none', color: 'inherit' }}>
          <span className="hx-logo" />
          Finance CRM
        </Link>
        <nav className="hx-nav" aria-label="Main">
          {items.filter((i) => !i.admin || profile?.role === 'admin').map((i) => (
            <Link
              key={i.label}
              to={i.to}
              aria-current={i.prefixes.some((p) => pathname.startsWith(p)) ? 'page' : undefined}
            >
              {i.label}
            </Link>
          ))}
        </nav>
        <div className="hx-who">
          <span>{profile?.role === 'admin' ? `Admin · ${name}` : name}</span>
          <span className="hx-avatar" aria-hidden="true">{initialsOf(name)}</span>
          <button className="hx-chip" onClick={signOut}>Sign out</button>
        </div>
      </header>
      {children}
    </div>
  )
}
