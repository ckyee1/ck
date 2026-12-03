import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import AppShell from './AppShell'

const tabs = [
  ['Users and roles', '/admin/users'],
  ['Templates', '/admin/templates'],
  ['Retention', '/admin/retention'],
  ['Audit log', '/admin/audit'],
  ['Health', '/admin/health'],
  ['Migration', '/admin/migration'],
]

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <AppShell user="Admin · Daniel Lim" initials="DL">
      <div className="hx-split">
        <nav className="hx-tabs" style={{ flex: '0 0 200px' }} aria-label="Admin sections">
          {tabs.map(([label, to]) => (
            <NavLink key={to} to={to} className="hx-tab">
              {label}
            </NavLink>
          ))}
        </nav>
        {children}
      </div>
    </AppShell>
  )
}
