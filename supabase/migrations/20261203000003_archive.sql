-- Phase 3: archive. Raw webhook store, inbox view, search RPC.
-- Tables/views created after migration 2 get Supabase's default grants, so revoke explicitly.

alter table media add column filename text;
create index on messages (created_at desc);

-- Raw payloads are stored before processing, so nothing is lost if processing fails.
-- Rows with error is not null or processed_at is null are the dead-letter queue.
create table webhook_events (
  id bigint generated always as identity primary key,
  received_at timestamptz not null default now(),
  payload jsonb not null,
  processed_at timestamptz,
  error text
);
alter table webhook_events enable row level security; -- no policies: service role only
revoke all on webhook_events from anon, authenticated;

-- Inbox list: one row per conversation with latest message. security_invoker = RLS applies to the caller.
create view inbox with (security_invoker = on) as
select
  c.id,
  c.assignee,
  p.name as assignee_name,
  c.queue_id,
  c.status,
  c.last_inbound_at,
  ct.phone,
  coalesce(cu.name, ct.wa_name, ct.phone) as name,
  cu.account,
  lm.created_at as last_at,
  coalesce(lm.body, '[' || lm.type || ']') as preview,
  lm.direction as last_dir,
  lm.status as last_status
from conversations c
join contacts ct on ct.id = c.contact_id
left join profiles p on p.user_id = c.assignee
left join contact_customer_links l on l.contact_id = ct.id and l.unlinked_at is null
left join m3_customers cu on cu.id = l.customer_id
left join lateral (
  select m.created_at, m.body, m.type, m.direction, m.status
  from messages m where m.conversation_id = c.id
  order by m.created_at desc limit 1
) lm on true;

revoke all on inbox from anon;
grant select on inbox to authenticated;

-- Search by customer/phone and date range. shortcut: no message-text search yet (flow asks customer + date only);
-- add a pg_trgm GIN index on messages.body when text search is wanted.
create function search_messages(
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
language sql stable security invoker set search_path = public as $$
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
         or cu.name ilike '%' || p_q || '%')
    and (p_from is null or m.created_at >= p_from)
    and (p_to is null or m.created_at < p_to + 1)
    and (not p_files_only or md.id is not null)
  order by m.created_at desc
  limit 200
$$;

revoke execute on function search_messages(text, date, date, boolean) from public, anon;
grant execute on function search_messages(text, date, date, boolean) to authenticated;
