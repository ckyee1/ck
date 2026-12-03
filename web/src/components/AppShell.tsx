import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'

const items: { label: string; to: string; prefixes: string[] }[] = [
  { label: 'Inbox', to: '/inbox', prefixes: ['/inbox', '/link'] },
  { label: 'Proofs', to: '/proofs', prefixes: ['/proofs'] },
  { label: 'Customers', to: '/customers/tf-0412', prefixes: ['/customers'] },
  { label: 'Search', to: '/search', prefixes: ['/search'] },
  { label: 'Admin', to: '/admin/health', prefixes: ['/admin'] },
]

export default function AppShell({
  user = 'Aisyah Rahman',
  initials = 'AR',
  children,
}: {
  user?: string
  initials?: string
  children: ReactNode
}) {
  const { pathname } = useLocation()
  return (
    <div className="hx-app">
      <header className="hx-top">
        <Link to="/inbox" className="hx-brand" style={{ textDecoration: 'none', color: 'inherit' }}>
          <span className="hx-logo" />
          Finance CRM
        </Link>
        <nav className="hx-nav" aria-label="Main">
          {items.map((i) => (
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
          <span>{user}</span>
          <span className="hx-avatar" aria-hidden="true">{initials}</span>
        </div>
      </header>
      {children}
    </div>
  )
}
