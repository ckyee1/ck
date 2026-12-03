-- Phase 4: assignment through RPCs only, default queue.
-- Assignment rules (assumed, confirm): any staff may claim an unassigned conversation or one already theirs;
-- only finance_lead/admin may take over someone else's conversation or assign it to another person.

-- Clients can no longer update conversations directly; only these functions (and the service role) can.
drop policy "staff assign" on conversations;

create function claim_conversation(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r app_role; cur uuid;
begin
  if not is_staff() then raise exception 'not allowed'; end if;
  select role into r from profiles where user_id = me;
  select assignee into cur from conversations where id = p_id for update;
  if not found then raise exception 'conversation not found'; end if;
  if cur is not null and cur <> me and r = 'agent' then raise exception 'assigned to someone else'; end if;
  update conversations set assignee = me where id = p_id;
end $$;

create function release_conversation(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r app_role; cur uuid;
begin
  if not is_staff() then raise exception 'not allowed'; end if;
  select role into r from profiles where user_id = me;
  select assignee into cur from conversations where id = p_id for update;
  if not found then raise exception 'conversation not found'; end if;
  if cur is distinct from me and r = 'agent' then raise exception 'only the assignee or a lead can release'; end if;
  update conversations set assignee = null where id = p_id;
end $$;

create function assign_conversation(p_id uuid, p_assignee uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r app_role;
begin
  if not is_staff() then raise exception 'not allowed'; end if;
  select role into r from profiles where user_id = auth.uid();
  if r = 'agent' then raise exception 'only a lead or admin can assign'; end if;
  if p_assignee is not null and not exists (select 1 from profiles where user_id = p_assignee and active) then
    raise exception 'assignee is not an active user';
  end if;
  update conversations set assignee = p_assignee where id = p_id;
  if not found then raise exception 'conversation not found'; end if;
end $$;

revoke execute on function claim_conversation(uuid), release_conversation(uuid), assign_conversation(uuid, uuid) from public, anon;
grant execute on function claim_conversation(uuid), release_conversation(uuid), assign_conversation(uuid, uuid) to authenticated;

-- New conversations land in the first queue (by name). shortcut: single queue today; add routing rules when more exist.
create function set_default_queue() returns trigger language plpgsql as $$
begin
  if new.queue_id is null then
    select id into new.queue_id from queues order by name limit 1;
  end if;
  return new;
end $$;

create trigger conv_default_queue before insert on conversations
for each row execute function set_default_queue();

update conversations set queue_id = (select id from queues order by name limit 1) where queue_id is null;
