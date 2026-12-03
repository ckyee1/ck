-- Phase 7: admin, retention, health.

-- 1. Profiles: show email in the user list; admin cannot lock themselves or the system out ----------
alter table profiles add column email text;
update profiles p set email = u.email from auth.users u where u.id = p.user_id;

create or replace function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (user_id, name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)), new.email);
  return new;
end $$;

create function guard_profile_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then -- service role and the table owner are exempt (bootstrap)
    if auth.uid() = old.user_id and (new.role <> old.role or new.active <> old.active) then
      raise exception 'you cannot change your own role or status';
    end if;
    if old.role = 'admin' and old.active and (new.role <> 'admin' or not new.active)
       and not exists (select 1 from profiles where role = 'admin' and active and user_id <> old.user_id) then
      raise exception 'at least one active admin is required';
    end if;
  end if;
  return new;
end $$;

create trigger guard_profile before update on profiles
  for each row execute function guard_profile_change();
revoke execute on function guard_profile_change() from public, anon, authenticated;

-- 2. Retention -------------------------------------------------------------------------------
-- Eligible = older than the cutoff and not tied to a proof still being worked on.
create function retention_preview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare yrs int; cut timestamptz; msgs bigint; files bigint; bytes bigint; blocked bigint;
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  select (value #>> '{}')::int into yrs from settings where key = 'retention_years';
  if yrs is null then
    return jsonb_build_object('years', null, 'cutoff', null, 'messages', 0, 'files', 0, 'bytes', 0, 'blocked', 0);
  end if;
  cut := now() - make_interval(years => yrs);
  select count(*) into msgs from messages m where m.created_at < cut and not exists (
    select 1 from media md join proofs p on p.media_id = md.id where md.message_id = m.id and p.status in ('new', 'in_review'));
  select count(*), coalesce(sum(md.size_bytes), 0) into files, bytes
    from media md join messages m on m.id = md.message_id where m.created_at < cut and not exists (
      select 1 from media md2 join proofs p on p.media_id = md2.id where md2.message_id = m.id and p.status in ('new', 'in_review'));
  select count(*) into blocked from messages m where m.created_at < cut and exists (
    select 1 from media md join proofs p on p.media_id = md.id where md.message_id = m.id and p.status in ('new', 'in_review'));
  return jsonb_build_object('years', yrs, 'cutoff', cut, 'messages', msgs, 'files', files, 'bytes', bytes, 'blocked', blocked);
end $$;

create function set_retention_years(p_years int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if p_years is not null and (p_years < 1 or p_years > 50) then raise exception 'years must be between 1 and 50'; end if;
  insert into settings (key, value, updated_by) values ('retention_years', to_jsonb(p_years), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
end $$;

-- Service role only: used by the retention-purge edge function, which deletes the files first.
create function purge_candidates(p_cutoff timestamptz, p_limit int) returns table (message_id uuid, paths text[])
language sql stable security definer set search_path = public as $$
  select m.id, coalesce(array_agg(md.storage_path) filter (where md.id is not null), '{}')
  from messages m left join media md on md.message_id = m.id
  where m.created_at < p_cutoff and not exists (
    select 1 from media md2 join proofs p on p.media_id = md2.id where md2.message_id = m.id and p.status in ('new', 'in_review'))
  group by m.id order by min(m.created_at) limit p_limit
$$;

create function purge_delete(p_ids uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  delete from proof_allocations where proof_id in (
    select p.id from proofs p join media md on md.id = p.media_id where md.message_id = any (p_ids));
  delete from proof_difference where proof_id in (
    select p.id from proofs p join media md on md.id = p.media_id where md.message_id = any (p_ids));
  update proofs set reject_message_id = null where reject_message_id = any (p_ids);
  delete from proofs where media_id in (select id from media where message_id = any (p_ids));
  delete from media where message_id = any (p_ids);
  delete from messages where id = any (p_ids);
  get diagnostics n = row_count;
  return n;
end $$;

create function purge_finish(p_actor uuid, p_messages int, p_files int, p_cutoff timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare lid uuid;
begin
  insert into purge_log (messages_deleted, files_deleted, actor) values (p_messages, p_files, p_actor) returning id into lid;
  delete from webhook_events where received_at < p_cutoff; -- raw payloads hold message text
  insert into audit_log (actor, action, entity, entity_id, after)
  values (p_actor, 'PURGE', 'purge_log', lid::text, jsonb_build_object('messages', p_messages, 'files', p_files, 'cutoff', p_cutoff));
end $$;

revoke execute on function purge_candidates(timestamptz, int), purge_delete(uuid[]), purge_finish(uuid, int, int, timestamptz)
  from public, anon, authenticated;
revoke execute on function retention_preview(), set_retention_years(int) from public, anon;
grant execute on function retention_preview(), set_retention_years(int) to authenticated;

-- 3. Health snapshot (admin) ---------------------------------------------------------------------
create function health_snapshot() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  return jsonb_build_object(
    'webhook_last', (select max(received_at) from webhook_events),
    'webhook_failed', (select count(*) from webhook_events where error is not null or (processed_at is null and received_at < now() - interval '2 minutes')),
    'ocr_failed_24h', (select count(*) from proofs where ocr ->> 'error' is not null and created_at > now() - interval '24 hours'),
    'ocr_waiting', (select count(*) from proofs where status in ('new', 'in_review') and ocr is null and created_at < now() - interval '10 minutes'),
    'files', (select count(*) from media),
    'bytes', (select coalesce(sum(size_bytes), 0) from media),
    'last_purge', (select max(ran_at) from purge_log)
  );
end $$;
revoke execute on function health_snapshot() from public, anon;
grant execute on function health_snapshot() to authenticated;

-- 4. Number migration checklist ---------------------------------------------------------------------
insert into migration_steps (n, title, note, state) values
  (1, 'Meta business verification', 'Not started', 'todo'),
  (2, 'Choose provider', 'Not started', 'todo'),
  (3, 'Cut-over plan', 'Not started', 'todo'),
  (4, 'Test number works end to end', 'Not started', 'todo'),
  (5, 'Migrate number', 'Not started', 'todo'),
  (6, 'Point webhook at production', 'Not started', 'todo')
on conflict (n) do update set title = excluded.title where migration_steps.state = 'todo';
