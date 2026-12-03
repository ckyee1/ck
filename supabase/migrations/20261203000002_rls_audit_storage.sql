-- Phase 2: access control, audit trail, storage.
-- shortcut: role is read from profiles in is_staff()/is_admin() on every query, not from a JWT claim.
--           Fine at ~20 staff; move to a custom access-token hook if RLS cost shows up in P8 load tests.

-- Lock down defaults: anon gets nothing, authenticated gets only what policies allow ----------
revoke all on all tables in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;
-- Messages, media and audit are write-once from the client's point of view.
-- Only the service role (Edge Functions) writes them.
revoke insert, update, delete on messages, media, audit_log from authenticated;

-- Helpers ------------------------------------------------------------------
create function is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where user_id = auth.uid() and active)
$$;

create function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where user_id = auth.uid() and active and role = 'admin')
$$;

revoke execute on function is_staff(), is_admin() from public, anon;
grant execute on function is_staff(), is_admin() to authenticated;

-- Enable RLS everywhere ----------------------------------------------------
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Staff can read the working tables ---------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'queues', 'queue_members', 'contacts', 'contact_customer_links', 'conversations',
    'messages', 'media', 'm3_customers', 'm3_invoices', 'm3_sync_runs',
    'proofs', 'proof_allocations', 'proof_difference', 'settings'
  ] loop
    execute format('create policy "staff read" on public.%I for select to authenticated using (is_staff())', t);
  end loop;
end $$;

-- Profiles: staff see everyone (names for assignee lists); a user always sees self
-- (so an inactive user can be told "waiting for approval"). Only admin changes them.
create policy "read profiles" on profiles for select to authenticated
  using (user_id = auth.uid() or is_staff());
create policy "admin update profiles" on profiles for update to authenticated
  using (is_admin()) with check (is_admin());

-- Staff working writes -----------------------------------------------------
create policy "staff assign" on conversations for update to authenticated
  using (is_staff()) with check (is_staff());

create policy "staff link" on contact_customer_links for insert to authenticated
  with check (is_staff() and linked_by = auth.uid());
create policy "staff unlink" on contact_customer_links for update to authenticated
  using (is_staff()) with check (is_staff());

create policy "staff handle proofs" on proofs for update to authenticated
  using (is_staff()) with check (is_staff());
create policy "staff allocate" on proof_allocations for insert to authenticated
  with check (is_staff());
create policy "staff difference" on proof_difference for insert to authenticated
  with check (is_staff());

-- Templates: agents see approved only, admin sees all and manages --------------
create policy "read templates" on wa_templates for select to authenticated
  using (is_admin() or (is_staff() and approval_state = 'approved'));
create policy "admin templates" on wa_templates for all to authenticated
  using (is_admin()) with check (is_admin());

-- Admin only ---------------------------------------------------------------
create policy "admin settings" on settings for all to authenticated
  using (is_admin()) with check (is_admin());
create policy "admin queues" on queues for all to authenticated
  using (is_admin()) with check (is_admin());
create policy "admin queue members" on queue_members for all to authenticated
  using (is_admin()) with check (is_admin());
create policy "admin migration steps" on migration_steps for all to authenticated
  using (is_admin()) with check (is_admin());
create policy "admin read audit" on audit_log for select to authenticated using (is_admin());
create policy "admin read purge log" on purge_log for select to authenticated using (is_admin());
create policy "admin read health" on health_checks for select to authenticated using (is_admin());
-- settings above also gives staff read via the loop; the admin policy adds write.

-- Audit trail --------------------------------------------------------------
create function audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare k text := tg_argv[0];
begin
  insert into audit_log (actor, action, entity, entity_id, before, after)
  values (
    auth.uid(), tg_op, tg_table_name,
    coalesce(to_jsonb(new) ->> k, to_jsonb(old) ->> k),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return coalesce(new, old);
end $$;

create trigger audit_profiles after insert or update or delete on profiles
  for each row execute function audit_row('user_id');
create trigger audit_settings after insert or update or delete on settings
  for each row execute function audit_row('key');
create trigger audit_links after insert or update on contact_customer_links
  for each row execute function audit_row('id');
create trigger audit_queue_members after insert or delete on queue_members
  for each row execute function audit_row('user_id');
create trigger audit_conversation_assign after update of assignee, queue_id on conversations
  for each row execute function audit_row('id');
create trigger audit_proof_status after update of status on proofs
  for each row execute function audit_row('id');

-- Append-only: blocked for every role, including service role and table owner.
create function audit_block() returns trigger language plpgsql as $$
begin
  raise exception 'audit_log is append-only';
end $$;

create trigger audit_no_change before update or delete on audit_log
  for each row execute function audit_block();
create trigger audit_no_truncate before truncate on audit_log
  for each statement execute function audit_block();

-- Realtime (inbox + proof queue) -------------------------------------------
alter publication supabase_realtime add table messages, conversations, proofs;

-- Storage: private bucket, staff read via signed URLs, writes only by service role ---
insert into storage.buckets (id, name, public) values ('wa-media', 'wa-media', false)
on conflict (id) do nothing;

create policy "staff read wa-media" on storage.objects for select to authenticated
  using (bucket_id = 'wa-media' and public.is_staff());
