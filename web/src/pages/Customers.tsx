import { useState } from 'react'
import { Link } from 'react-router-dom'
import AppShell from '../components/AppShell'
import { useCustomerSearch } from '../hooks'

const cols = '1.6fr 1fr 1.2fr 0.8fr'

export default function Customers() {
  const [q, setQ] = useState('')
  const { data, loading, error } = useCustomerSearch(q)
  return (
    <AppShell>
      <h1 className="hx-h1">Customers</h1>
      <div className="hx-field" style={{ maxWidth: 420 }}>
        <label htmlFor="cq">Name, account number or phone</label>
        <input id="cq" className="hx-input" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {error && <div className="hx-banner hx-banner--err" role="alert">{error}</div>}
      <section className="hx-col" style={{ gap: 8 }} aria-label="Customers">
        <div className="hx-tr hx-tr--head" style={{ ['--cols' as string]: cols }}><span>Customer</span><span>Account</span><span>Phone</span><span>Unpaid</span></div>
        {(data ?? []).map((c) => (
          <Link key={c.id} to={`/customers/${encodeURIComponent(c.account)}`} className="hx-tr" style={{ ['--cols' as string]: cols, textDecoration: 'none', color: 'inherit' }}>
            <strong>{c.name}</strong><span>{c.account}</span><span>{c.phone ?? '—'}</span><span>{c.unpaid}</span>
          </Link>
        ))}
        {!loading && data?.length === 0 && <span className="hx-cap" role="status">{q ? 'No customers match.' : 'No customers yet. An admin can import M3 data under Admin → M3 sync.'}</span>}
        {loading && !data && <span className="hx-cap" role="status">Loading…</span>}
      </section>
    </AppShell>
  )
}
