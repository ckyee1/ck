// Erase one contact's messages, files, proofs and raw webhook payloads (PDPA request). Irreversible, so:
//   - caller must be an active admin
//   - body must be { contact_id, confirm: "<the contact's phone number>" }
//   - refused when the contact has verified payment proofs (financial records; a person decides)
// Files are removed from Storage first, then the rows, same order as retention-purge.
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
  const id = typeof body.contact_id === 'string' ? body.contact_id : ''
  const c = await db.from('contacts').select('phone').eq('id', id).maybeSingle()
  if (!c.data) return reply(404, { error: 'contact not found' })
  if (body.confirm !== c.data.phone) return reply(400, { error: 'type the contact phone number to confirm' })

  const verified = await db.from('proofs').select('id, conversations!inner(contact_id)', { count: 'exact', head: true })
    .eq('status', 'verified').eq('conversations.contact_id', id)
  if (verified.error) return reply(500, { error: verified.error.message })
  if ((verified.count ?? 0) > 0) return reply(409, { error: 'contact has verified payment proofs: keep financial records, review manually' })

  const f = await db.rpc('subject_files', { p_contact: id })
  if (f.error) return reply(500, { error: f.error.message })
  const paths = (f.data ?? []) as string[]
  for (let i = 0; i < paths.length; i += 100) {
    const rm = await db.storage.from('wa-media').remove(paths.slice(i, i + 100))
    if (rm.error) return reply(500, { error: `file delete failed: ${rm.error.message}` })
  }

  const del = await db.rpc('subject_erase', { p_contact: id, p_actor: u.user.id })
  if (del.error) return reply(500, { error: del.error.message })
  return reply(200, { ok: true, messages: del.data?.messages ?? 0, files: paths.length })
})
