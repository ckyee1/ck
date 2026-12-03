-- Phase 11: failure alerts. Every 10 minutes pg_cron scans for problems and records them in `alerts`.
-- When an alert email is set, new and still-open problems (re-sent every 6 h) and recoveries go out through the
-- alert-send edge function (Resend). With no email set, alerts are still recorded and shown on the Health page.
create table alerts (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  detail text not null,
  first_seen timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  notified_at timestamptz,
  resolved_at timestamptz
);
create unique index alerts_one_open on alerts (kind) where resolved_at is null;
create index alerts_seen on alerts (first_seen desc);
alter table alerts enable row level security;
create policy "admin reads alerts" on alerts for select to authenticated using ((select is_admin()));
revoke all on alerts from anon;
revoke insert, update, delete on alerts from authenticated;

insert into settings (key, value) values ('alert_email', 'null') on conflict (key) do nothing;

select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'alert_cron_secret', 'shared with alert-send')
where not exists (select 1 from vault.secrets where name = 'alert_cron_secret');

create function set_alert_email(p_email text) returns void
language plpgsql security definer set search_path = public as $$
declare e text := nullif(trim(p_email), '');
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if e is not null and e !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'not a valid email address'; end if;
  insert into settings (key, value, updated_by) values ('alert_email', coalesce(to_jsonb(e), 'null'::jsonb), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke execute on function set_alert_email(text) from public, anon;
grant execute on function set_alert_email(text) to authenticated;

-- What is wrong right now. Windows are short so old, already-seen failures do not alert forever.
create function alert_scan() returns table (kind text, detail text)
language plpgsql stable security definer set search_path = public as $$
declare n bigint; yrs int; last_m3 record; last_ok timestamptz;
begin
  select count(*) into n from webhook_events
    where received_at > now() - interval '24 hours' and (error is not null or (processed_at is null and received_at < now() - interval '2 minutes'));
  if n > 0 then kind := 'webhook_failing'; detail := n || ' WhatsApp events failed to process in the last 24 h. Raw payloads are kept.'; return next; end if;

  select count(*) into n from messages where direction = 'out' and status = 'failed' and created_at > now() - interval '1 hour';
  if n > 0 then kind := 'send_failing'; detail := n || ' replies failed to send in the last hour.'; return next; end if;

  select count(*) into n from proofs where status in ('new', 'in_review') and ocr is null and created_at < now() - interval '10 minutes';
  if n > 0 then kind := 'ocr_stuck'; detail := n || ' proofs have waited over 10 minutes for OCR.'; return next; end if;
  select count(*) into n from proofs where ocr ->> 'error' is not null and created_at > now() - interval '24 hours';
  if n >= 3 then kind := 'ocr_failing'; detail := n || ' proofs failed OCR in the last 24 h.'; return next; end if;

  select * into last_m3 from m3_sync_runs where status <> 'running' order by started_at desc limit 1;
  if found and last_m3.status = 'failed' then kind := 'm3_failed'; detail := 'Last M3 import failed: ' || coalesce(last_m3.error, 'unknown error'); return next; end if;
  select max(finished_at) into last_ok from m3_sync_runs where status = 'ok';
  if last_ok is not null and last_ok < now() - interval '26 hours' then
    kind := 'm3_stale'; detail := 'No successful M3 import since ' || to_char(last_ok at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC.'; return next;
  end if;

  -- Automatic purge is on and old messages are still there: the scheduled run is not working.
  select (value #>> '{}')::int into yrs from settings where key = 'retention_years' and jsonb_typeof(value) = 'number';
  if yrs is not null and (select (value ->> 'enabled')::boolean from settings where key = 'purge_schedule') is true
     and coalesce((select max(ran_at) from purge_log), '-infinity') < now() - interval '36 hours'
     and exists (select 1 from messages m where m.created_at < now() - make_interval(years => yrs) and not exists (
           select 1 from media md join proofs p on p.media_id = md.id where md.message_id = m.id and p.status in ('new', 'in_review'))) then
    kind := 'purge_stalled'; detail := 'Automatic purge is on but messages past the retention period are still stored and no purge ran in 36 h.'; return next;
  end if;
end $$;

-- Record the scan. Returns what to email: problems to (re)send, and problems that just recovered.
create function alert_sync() returns jsonb
language plpgsql security definer set search_path = public as $$
declare scan jsonb; kinds text[]; rec jsonb := '[]'; send jsonb; r record; cur jsonb;
begin
  select coalesce(jsonb_agg(to_jsonb(s)), '[]') into scan from alert_scan() s;
  select coalesce(array_agg(x ->> 'kind'), '{}') into kinds from jsonb_array_elements(scan) x;
  for cur in select * from jsonb_array_elements(scan) loop
    insert into alerts (kind, detail) values (cur ->> 'kind', cur ->> 'detail')
    on conflict (kind) where resolved_at is null do update set detail = excluded.detail, last_seen = now();
  end loop;
  for r in update alerts set resolved_at = now()
           where resolved_at is null and kind <> all (kinds)
           returning kind, detail, notified_at loop
    if r.notified_at is not null then rec := rec || jsonb_build_object('kind', r.kind, 'detail', r.detail); end if;
  end loop;
  select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'detail', detail) order by first_seen), '[]') into send
    from alerts where resolved_at is null and (notified_at is null or notified_at < now() - interval '6 hours');
  return jsonb_build_object('send', send, 'recovered', rec);
end $$;

create function alert_mark_notified(p_kinds text[]) returns void
language sql security definer set search_path = public as $$
  update alerts set notified_at = now() where resolved_at is null and kind = any (p_kinds)
$$;

-- Every 10 minutes: scan, record, and hand anything to send to the edge function.
create function run_alert_check() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare res jsonb; to_addr text; sec text; base text;
begin
  res := alert_sync();
  select value #>> '{}' into to_addr from settings where key = 'alert_email' and jsonb_typeof(value) = 'string';
  if to_addr is null then return; end if;
  if jsonb_array_length(res -> 'send') = 0 and jsonb_array_length(res -> 'recovered') = 0 then return; end if;
  select decrypted_secret into sec from vault.decrypted_secrets where name = 'alert_cron_secret';
  select value #>> '{}' into base from settings where key = 'project_url';
  if sec is null or base is null then raise warning 'alert email skipped: secret or project_url missing'; return; end if;
  perform net.http_post(
    url := base || '/functions/v1/alert-send',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', sec),
    body := res || jsonb_build_object('to', to_addr),
    timeout_milliseconds := 30000);
end $$;

revoke execute on function alert_scan(), alert_sync(), alert_mark_notified(text[]), run_alert_check() from public, anon, authenticated;

select cron.unschedule('alert-check') where exists (select 1 from cron.job where jobname = 'alert-check');
select cron.schedule('alert-check', '*/10 * * * *', 'select public.run_alert_check()');
