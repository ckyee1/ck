// Placeholder data from Claude Design. Replaced by Supabase queries in Phase 3+.
// Screens must read this only through src/hooks.

export const templates = [
  { label: 'Proof received', text: 'Hi Teratai Foods, we received your payment slip and are checking it. We will update you soon.' },
  { label: 'Payment confirmed', text: 'Hi Teratai Foods, your payment has been confirmed. Thank you.' },
  { label: 'Proof rejected', text: 'Hi Teratai Foods, we could not match your payment slip. Please check the amount and send a new slip.' },
]

export type Proof = {
  id: string
  type: 'PDF' | 'JPG'
  name: string
  phone: string
  linked: boolean
  amount: string
  received: string
  flag: { label: string; cls: string }
  flagKey: 'ocr' | 'unknown' | 'duplicate' | 'differs' | 'multi'
  assigned: string
}
export const proofs: Proof[] = [
  { id: 'p1', type: 'PDF', name: 'Teratai Foods Sdn Bhd', phone: '+60 12-345 6789', linked: true, amount: 'RM 12,480.00', received: 'Today 10:42', flag: { label: 'OCR ready', cls: 'hx-badge--dark' }, flagKey: 'ocr', assigned: 'You' },
  { id: 'p2', type: 'JPG', name: '+60 12-345 6789', phone: 'Not linked to an account', linked: false, amount: 'RM 860.00', received: 'Today 10:31', flag: { label: 'Unknown sender', cls: 'hx-badge--pend' }, flagKey: 'unknown', assigned: 'Finance queue' },
  { id: 'p3', type: 'JPG', name: 'Maju Jaya Trading', phone: '+60 17-221 0098', linked: true, amount: 'RM 3,200.00', received: 'Today 09:12', flag: { label: 'Possible duplicate', cls: 'hx-badge--pend' }, flagKey: 'duplicate', assigned: 'Yusof' },
  { id: 'p4', type: 'JPG', name: 'Kedai Runcit Seng', phone: '+60 11-5550 1234', linked: true, amount: 'RM 450.00', received: 'Yesterday 16:20', flag: { label: 'OCR low confidence', cls: 'hx-badge--plain' }, flagKey: 'differs', assigned: 'Finance queue' },
  { id: 'p5', type: 'PDF', name: 'Bintang Niaga Sdn Bhd', phone: '+60 3-8888 2200', linked: true, amount: 'RM 27,905.50', received: 'Yesterday 14:05', flag: { label: 'Several invoices', cls: 'hx-badge--plain' }, flagKey: 'multi', assigned: 'Aisyah' },
  { id: 'p6', type: 'JPG', name: 'Sinar Mutiara Enterprise', phone: '+60 19-300 7788', linked: true, amount: 'RM 1,150.00', received: 'Yesterday 11:48', flag: { label: 'OCR ready', cls: 'hx-badge--plain' }, flagKey: 'ocr', assigned: 'Finance queue' },
]

export type Invoice = {
  id: string
  due: string
  total: number
  status: 'Unpaid' | 'Matched' | 'Verified'
}
export const invoices: Invoice[] = [
  { id: 'INV-2026-01290', due: '15 Dec', total: 3600, status: 'Unpaid' },
  { id: 'INV-2026-01252', due: '05 Dec', total: 920, status: 'Unpaid' },
  { id: 'INV-2026-01215', due: '30 Nov', total: 4000, status: 'Matched' },
  { id: 'INV-2026-01188', due: '15 Nov', total: 7980, status: 'Verified' },
  { id: 'INV-2026-01140', due: '28 Oct', total: 5260, status: 'Verified' },
]

export const customer = {
  id: 'tf-0412',
  initials: 'TF',
  name: 'Teratai Foods Sdn Bhd',
  account: 'TF-0412',
  phone: '+60 12-345 6789',
  linked: 'Linked 14 Nov by Yusof',
  syncAgeHours: 6,
  lastSync: '02 Dec 03:30',
  counts: { unpaid: 2, matched: 1, verified: 9, all: 12 },
}

export const accounts = [
  { id: 'tf-0412', name: 'Teratai Foods Sdn Bhd', sub: 'TF-0412 · Shah Alam', unpaid: '2 unpaid', match: 'Phone match' },
  { id: 'tf-0788', name: 'Teratai Foods (Penang) Sdn Bhd', sub: 'TF-0788 · Bayan Lepas', unpaid: '0 unpaid', match: 'Phone match' },
  { id: 'tm-0090', name: 'Teratai Mart', sub: 'TM-0090 · Klang', unpaid: '1 unpaid', match: 'Name match' },
]

export const rejectReasons = ['Amount does not match', 'Slip unreadable', 'Wrong account or reference', 'Duplicate slip']
export const rejectTemplates = ['Proof rejected: amount mismatch (approved)', 'Proof rejected: unreadable (approved)']

export const auditRows = [
  { time: '02 Dec 10:50', user: 'Aisyah Rahman', action: 'Verified proof', target: 'Teratai Foods · RM 12,480.00' },
  { time: '02 Dec 09:40', user: 'Yusof', action: 'Rejected proof, sent template', target: 'Maju Jaya Trading · Proof rejected' },
  { time: '01 Dec 16:22', user: 'Yusof', action: 'Changed account link', target: '+60 17-221 0098 · MJ-0150 to MJ-0151' },
  { time: '01 Dec 11:05', user: 'Daniel Lim', action: 'Deactivated user', target: 'Farid (history kept)' },
]

export const migrationSteps = [
  { n: 1, title: 'Meta business verification', note: 'Done 18 Nov', state: 'done' },
  { n: 2, title: 'Choose provider', note: 'Done 25 Nov', state: 'done' },
  { n: 3, title: 'Cut-over plan', note: 'Waiting for approval', state: 'warn' },
  { n: 4, title: 'Migrate number', note: 'Not started', state: 'todo' },
] as const
