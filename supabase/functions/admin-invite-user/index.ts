// Admin adds a staff member: sends a Supabase Auth invite and activates the profile with the chosen role.
//   POST { email, name?, role }   caller must be an active admin
// The invite email needs Auth > SMTP configured and Auth > URL Configuration > Site URL set to the Netlify URL.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const url = Deno.env.get('SUPABASE_URL')!
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const cors = {
  'Access-Control-Allow-Origin': '*', // auth is the JWT, not the origin
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })
  if (req.method !== 'POST') return reply(405, { error: 'method not allowed' })

  const auth = req.headers.get('authorization') ?? ''
  const { data: u } = await createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } }).auth.getUser()
  if (!u.user) return reply(401, { error: 'not signed in' })
  const me = await db.from('profiles').select('active,role').eq('user_id', u.user.id).maybeSingle()
  if (!me.data?.active || me.data.role !== 'admin') return reply(403, { error: 'admin only' })

  const body = await req.json().catch(() => ({}))
  const email = String(body.email ?? '').trim().toLowerCase()
  const name = String(body.name ?? '').trim()
  const role = String(body.role ?? 'agent')
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return reply(400, { error: 'enter a valid email' })
  if (!['agent', 'finance_lead', 'admin'].includes(role)) return reply(400, { error: 'unknown role' })

  const inv = await db.auth.admin.inviteUserByEmail(email, { data: name ? { name } : {} })
  if (inv.error || !inv.data.user) return reply(409, { error: inv.error?.message ?? 'invite failed' })
  const up = await db.from('profiles').update({ role, active: true, ...(name ? { name } : {}) }).eq('user_id', inv.data.user.id)
  if (up.error) return reply(500, { error: up.error.message })
  return reply(200, { ok: true, user_id: inv.data.user.id })
})
