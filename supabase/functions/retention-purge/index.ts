// Delete messages, files and proofs older than the retention period. Irreversible, so:
//   - caller must be an active admin
//   - retention_years must be set
//   - body must be { confirm: "PURGE" }
// Files are removed from Storage first, then the database rows, so a failure never leaves rows pointing at nothing
// without the next run being able to finish the job. Proofs still new or in review are never purged.
import { createClient } from 'jsr:@supabase/supabase-js@2'

const url = Deno.env.get('SUPABASE_URL')!
const db = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const BATCH = 200
const MAX_BATCHES = 25 // one call purges at most 5000 messages; the UI says "run again" if more remain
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
  if (body.confirm !== 'PURGE') return reply(400, { error: 'type PURGE to confirm' })

  const s = await db.from('settings').select('value').eq('key', 'retention_years').maybeSingle()
  const years = typeof s.data?.value === 'number' ? s.data.value : null
  if (!years) return reply(409, { error: 'retention period is not set' })
  const cutoff = new Date()
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - years)

  let messages = 0, files = 0, more = false
  for (let i = 0; i < MAX_BATCHES; i++) {
    const c = await db.rpc('purge_candidates', { p_cutoff: cutoff.toISOString(), p_limit: BATCH })
    if (c.error) return reply(500, { error: c.error.message, messages, files })
    const rows = (c.data ?? []) as { message_id: string; paths: string[] }[]
    if (rows.length === 0) break
    const paths = rows.flatMap((r) => r.paths)
    if (paths.length) {
      const rm = await db.storage.from('wa-media').remove(paths)
      if (rm.error) return reply(500, { error: `file delete failed: ${rm.error.message}`, messages, files })
    }
    const del = await db.rpc('purge_delete', { p_ids: rows.map((r) => r.message_id) })
    if (del.error) return reply(500, { error: del.error.message, messages, files })
    messages += rows.length
    files += paths.length
    if (i === MAX_BATCHES - 1) more = true
  }

  const fin = await db.rpc('purge_finish', { p_actor: u.user.id, p_messages: messages, p_files: files, p_cutoff: cutoff.toISOString() })
  if (fin.error) return reply(500, { error: fin.error.message, messages, files })
  return reply(200, { ok: true, messages, files, more })
})
