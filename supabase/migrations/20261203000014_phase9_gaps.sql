-- Phase 9: close known gaps. Message-text search, reopening a handled proof, erasing one contact's data.

-- 1. Message-text search ---------------------------------------------------------------------------
create index messages_body_trgm on messages using gin (body extensions.gin_trgm_ops);

create or replace function search_messages(
  p_q text default null,
  p_from date default null,
  p_to date default null,
  p_files_only boolean default false
) returns table (
  message_id uuid,
  conversation_id uuid,
  created_at timestamptz,
  type text,
  body text,
  filename text,
  storage_path text,
  mime text,
  size_bytes bigint,
  name text,
  phone text
)
language sql stable security invoker set search_path = public, extensions as $$
  select m.id, m.conversation_id, m.created_at, m.type, m.body,
         md.filename, md.storage_path, md.mime, md.size_bytes,
         coalesce(cu.name, ct.wa_name, ct.phone), ct.phone
  from messages m
  join conversations c on c.id = m.conversation_id
  join contacts ct on ct.id = c.contact_id
  left join media md on md.message_id = m.id
  left join contact_customer_links l on l.contact_id = ct.id and l.unlinked_at is null
  left join m3_customers cu on cu.id = l.customer_id
  where (coalesce(p_q, '') = ''
         or ct.phone ilike '%' || p_q || '%'
         or ct.wa_name ilike '%' || p_q || '%'
         or cu.name ilike '%' || p_q || '%'
         or m.body ilike '%' || p_q || '%'
         or md.filename ilike '%' || p_q || '%')
    and (p_from is null or m.created_at >= p_from)
    and (p_to is null or m.created_at < p_to + 1)
    and (not p_files_only or md.id is not null)
  order by m.created_at desc
  limit 200
$$;

-- 2. Reopen a verified or rejected proof (lead or admin) ---------------------------------------------
-- Allocations and difference rows are deleted, so a snapshot goes to the audit log first. The status
-- change itself is audited by the existing proofs trigger.
create function reopen_proof(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r app_role; pr proofs; snap jsonb;
begin
  if not is_staff() then raise exception 'not allowed'; end if;
  select role into r from profiles where user_id = me;
  if r not in ('finance_lead', 'admin') then raise exception 'only a finance lead or admin can reopen a proof'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason is required'; end if;
  select * into pr from proofs where id = p_id for update;
  if not found then raise exception 'proof not found'; end if;
  if pr.status not in ('verified', 'rejected') then raise exception 'proof is not handled yet'; end if;

  select jsonb_build_object(
    'allocations', coalesce((select jsonb_agg(to_jsonb(a)) from proof_allocations a where a.proof_id = p_id), '[]'),
    'difference', (select to_jsonb(d) from proof_difference d where d.proof_id = p_id),
    'previous_status', pr.status, 'reject_reason', pr.reject_reason, 'handled_by', pr.handled_by, 'handled_at', pr.handled_at
  ) into snap;
  insert into audit_log (actor, action, entity, entity_id, before, after)
  values (me, 'REOPEN', 'proofs', p_id::text, snap, jsonb_build_object('reason', trim(p_reason)));

  delete from proof_allocations where proof_id = p_id;
  delete from proof_difference where proof_id = p_id;
  update proofs set status = 'new', claimed_by = null, handled_by = null, handled_at = null, reject_reason = null where id = p_id;
end $$;

revoke execute on function reopen_proof(uuid, text) from public, anon;
grant execute on function reopen_proof(uuid, text) to authenticated;

-- 3. Erase one contact's data (PDPA request) ----------------------------------------------------------
-- Admin sees the preview; the subject-erase edge function removes files first, then calls subject_erase.
-- Refused when the contact has verified payment proofs: those are financial records and need a person to decide.
create function subject_preview(p_contact uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ph text;
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  select phone into ph from contacts where id = p_contact;
  if ph is null then raise exception 'contact not found'; end if;
  return jsonb_build_object(
    'phone', ph,
    'messages', (select count(*) from messages m join conversations c on c.id = m.conversation_id where c.contact_id = p_contact),
    'files', (select count(*) from media md join messages m on m.id = md.message_id join conversations c on c.id = m.conversation_id where c.contact_id = p_contact),
    'verified_proofs', (select count(*) from proofs p join conversations c on c.id = p.conversation_id where c.contact_id = p_contact and p.status = 'verified')
  );
end $$;

create function subject_files(p_contact uuid) returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(md.storage_path), '{}')
  from media md join messages m on m.id = md.message_id join conversations c on c.id = m.conversation_id
  where c.contact_id = p_contact
$$;

create function subject_erase(p_contact uuid, p_actor uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare ph text; digits text; ids uuid[]; msgs int; convs uuid[];
begin
  select phone into ph from contacts where id = p_contact for update;
  if ph is null then raise exception 'contact not found'; end if;
  if exists (select 1 from proofs p join conversations c on c.id = p.conversation_id
             where c.contact_id = p_contact and p.status = 'verified') then
    raise exception 'contact has verified payment proofs: keep financial records, review manually';
  end if;
  select array_agg(id) into convs from conversations where contact_id = p_contact;
  select coalesce(array_agg(id), '{}') into ids from messages where conversation_id = any (coalesce(convs, '{}'));
  msgs := cardinality(ids);

  delete from proof_allocations where proof_id in (select id from proofs where conversation_id = any (coalesce(convs, '{}')));
  delete from proof_difference where proof_id in (select id from proofs where conversation_id = any (coalesce(convs, '{}')));
  delete from proofs where conversation_id = any (coalesce(convs, '{}'));
  delete from media where message_id = any (ids);
  delete from messages where id = any (ids);
  delete from conversations where contact_id = p_contact;
  delete from contact_customer_links where contact_id = p_contact;
  digits := regexp_replace(ph, '\D', '', 'g');
  delete from webhook_events where payload::text like '%' || digits || '%'; -- raw payloads hold the number and text
  delete from contacts where id = p_contact;

  insert into audit_log (actor, action, entity, entity_id, after)
  values (p_actor, 'ERASE', 'contacts', p_contact::text, jsonb_build_object('messages', msgs, 'phone_last4', right(ph, 4)));
  return jsonb_build_object('messages', msgs);
end $$;

revoke execute on function subject_preview(uuid) from public, anon;
grant execute on function subject_preview(uuid) to authenticated;
revoke execute on function subject_files(uuid), subject_erase(uuid, uuid) from public, anon, authenticated;
