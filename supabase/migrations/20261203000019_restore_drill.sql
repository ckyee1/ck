-- Phase 14: restore-drill record. Supabase does not expose backup status to SQL, so an admin records
-- each successful restore test; an alert fires when the last one is over 90 days old.
-- No alert before the first drill is recorded (cutover step 6 asks for it before go-live).

create function record_restore_drill(p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  insert into settings (key, value, updated_by)
  values ('restore_drill', jsonb_build_object('at', now(), 'note', left(nullif(trim(p_note), ''), 200)), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  insert into audit_log (actor, action, entity, entity_id, after)
  values (auth.uid(), 'RESTORE_DRILL', 'settings', 'restore_drill', jsonb_build_object('note', left(nullif(trim(p_note), ''), 200)));
end $$;
revoke execute on function record_restore_drill(text) from public, anon;
grant execute on function record_restore_drill(text) to authenticated;

-- Keep the existing scan as is and add one more check on top.
alter function alert_scan() rename to alert_scan_core;

create function alert_scan() returns table (kind text, detail text)
language plpgsql stable security definer set search_path = public as $$
declare d timestamptz;
begin
  return query select c.kind, c.detail from alert_scan_core() c;
  select (value ->> 'at')::timestamptz into d from settings where key = 'restore_drill';
  if d is not null and d < now() - interval '90 days' then
    kind := 'restore_drill_overdue';
    detail := 'Last restore test was ' || to_char(d at time zone 'utc', 'YYYY-MM-DD') || '. Restore a backup into a scratch project and record it on the Health page.';
    return next;
  end if;
end $$;

revoke execute on function alert_scan() from public, anon, authenticated;
revoke execute on function alert_scan_core() from public, anon, authenticated;
