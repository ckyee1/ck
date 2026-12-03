import { useState } from 'react'
import AdminLayout from '../components/AdminLayout'
import { fmtStamp, importM3, syncWarning, useSyncState, type ImportResult } from '../hooks'
import { parseCsv, parseMoney } from '../lib/csv'

type Cust = { account: string; name: string; phone: string }
type Inv = { invoice_no: string; account: string; due_date: string; total: number }
type Parsed = { customers: Cust[]; invoices: Inv[]; errors: string[] }

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s))

function validate(cText: string, iText: string): Parsed {
  const errors: string[] = []
  const customers: Cust[] = []
  const invoices: Inv[] = []
  // The database upsert fails on a repeated key inside one file, so catch it here with the row number.
  const seenAcc = new Set<string>()
  const seenInv = new Set<string>()
  parseCsv(cText).forEach((r, k) => {
    const n = k + 2 // header is row 1
    if (!r.account || !r.name) errors.push(`Customers row ${n}: account and name are required.`)
    else if (seenAcc.has(r.account)) errors.push(`Customers row ${n}: account "${r.account}" appears more than once.`)
    else { seenAcc.add(r.account); customers.push({ account: r.account, name: r.name, phone: r.phone ?? '' }) }
  })
  parseCsv(iText).forEach((r, k) => {
    const n = k + 2
    const total = parseMoney(r.total ?? '')
    if (!r.invoice_no || !r.account) errors.push(`Invoices row ${n}: invoice_no and account are required.`)
    else if (total === null) errors.push(`Invoices row ${n}: total "${r.total ?? ''}" is not a number.`)
    else if (r.due_date && !isDate(r.due_date)) errors.push(`Invoices row ${n}: due_date "${r.due_date}" must be YYYY-MM-DD.`)
    else if (seenInv.has(r.invoice_no)) errors.push(`Invoices row ${n}: invoice_no "${r.invoice_no}" appears more than once.`)
    else { seenInv.add(r.invoice_no); invoices.push({ invoice_no: r.invoice_no, account: r.account, due_date: r.due_date, total }) }
  })
  return { customers, invoices, errors }
}

export default function AdminM3() {
  const sync = useSyncState()
  const [cText, setC] = useState('')
  const [iText, setI] = useState('')
  const [parsed, setParsed] = useState<Parsed | null>(null)
  const [result, setResult] = useState<ImportResult | null>(null)
  const [busy, setBusy] = useState(false)

  const read = (set: (t: string) => void) => async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    set(f ? await f.text() : '')
    setParsed(null); setResult(null)
  }
  const preview = () => { setParsed(validate(cText, iText)); setResult(null) }
  const run = async () => {
    if (!parsed) return
    setBusy(true)
    // empty due_date must reach the DB as null, not ''
    const r = await importM3(parsed.customers, parsed.invoices.map((i) => ({ ...i, due_date: i.due_date || null })))
    setResult(r); setBusy(false); sync.reload()
  }
  const warn = syncWarning(sync.data)
  const canImport = parsed && parsed.errors.length === 0 && parsed.customers.length + parsed.invoices.length > 0

  return (
    <AdminLayout>
      <section className="hx-col" style={{ flex: 1, gap: 16 }} aria-label="M3 sync">
        <h1 className="hx-h2">M3 sync</h1>
        {warn && <div className="hx-banner hx-banner--err" role="alert">{warn}</div>}
        <div className="hx-card">
          <h2 className="hx-h3">Import CSV</h2>
          <span className="hx-cap">Imports add or update rows by account and invoice number. They never delete anything.</span>
          <div className="hx-field"><label htmlFor="cf">Customers (account, name, phone)</label><input id="cf" type="file" accept=".csv,text/csv" onChange={read(setC)} /></div>
          <div className="hx-field"><label htmlFor="if">Invoices (invoice_no, account, due_date, total)</label><input id="if" type="file" accept=".csv,text/csv" onChange={read(setI)} /></div>
          <div className="hx-rowf">
            <button className="hx-btn hx-btn--ghost" onClick={preview} disabled={!cText && !iText}>Check files</button>
            <button className="hx-btn hx-btn--primary" onClick={run} disabled={!canImport || busy}>{busy ? 'Importing…' : 'Import'}</button>
          </div>
          {parsed && parsed.errors.length > 0 && (
            <div className="hx-banner hx-banner--err" role="alert">
              {parsed.errors.length} problem{parsed.errors.length > 1 ? 's' : ''}. Nothing imported.
              <ul>{parsed.errors.slice(0, 20).map((e) => <li key={e}>{e}</li>)}{parsed.errors.length > 20 && <li>…and {parsed.errors.length - 20} more</li>}</ul>
            </div>
          )}
          {parsed && parsed.errors.length === 0 && <div className="hx-banner" role="status">Ready: {parsed.customers.length} customers, {parsed.invoices.length} invoices.</div>}
          {result?.ok && <div className="hx-banner" role="status">Imported {result.customers} customers and {result.invoices} invoices. {result.skipped} invoices skipped (unknown account).</div>}
          {result && !result.ok && <div className="hx-banner hx-banner--err" role="alert">Import failed: {result.error}</div>}
        </div>

        <div className="hx-card">
          <h2 className="hx-h3">Recent imports</h2>
          {(sync.data?.runs ?? []).map((r) => (
            <div key={r.id} className="hx-rowf" style={{ justifyContent: 'space-between' }}>
              <span>{fmtStamp(r.started_at)}</span>
              <span className={'hx-badge ' + (r.status === 'ok' ? 'hx-badge--won' : r.status === 'failed' ? 'hx-badge--pend' : 'hx-badge--dark')}>{r.status}</span>
              <span className="hx-cap">{r.status === 'failed' ? r.error : `${r.row_count ?? 0} rows`}</span>
            </div>
          ))}
          {sync.data?.runs.length === 0 && <span className="hx-cap">No imports yet.</span>}
        </div>
      </section>
    </AdminLayout>
  )
}
