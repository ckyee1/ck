-- Phase 13: alert gaps. (1) holidays skip the silent-webhook alert, (2) the alert window is editable by an admin,
-- (3) a failed scheduled-purge call raises an alert instead of failing quietly.

-- 1. Holidays: days with no silent-webhook alert. Managed by an admin; nothing is pre-filled because public
-- holidays differ by state and some dates move each year.
create table alert_holidays (
  day date primary key,
  label text not null default ''
);
alter table alert_holidays enable row level security;
create policy "admin manages holidays" on alert_holidays for all to authenticated
  using ((select is_admin())) with check ((select is_admin()));
revoke all on alert_holidays from anon;

-- 2. Window: days (1 = Monday ... 7 = Sunday) and clock times in the configured time zone.
create function set_webhook_window(p_days int[], p_start text, p_end text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if p_days is null or cardinality(p_days) = 0 or exists (select 1 from unnest(p_days) d where d < 1 or d > 7) then
    raise exception 'pick at least one day';
  end if;
  if p_start !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or p_end !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'times must look like 09:00'; end if;
  if p_start::time >= p_end::time then raise exception 'start must be before end'; end if;
  update settings set value = jsonb_set(jsonb_set(jsonb_set(value, '{days}', to_jsonb((select array_agg(distinct d order by d) from unnest(p_days) d))),
                                '{start}', to_jsonb(p_start)), '{end}', to_jsonb(p_end)),
         updated_by = auth.uid(), updated_at = now()
   where key = 'webhook_silence';
end $$;
revoke execute on function set_webhook_window(int[], text, text) from public, anon;
grant execute on function set_webhook_window(int[], text, text) to authenticated;

create or replace function alert_silence_check(p_now timestamptz) returns text
language plpgsql stable security definer set search_path = public as $$
declare cfg jsonb; tz text; loc timestamp; win_start timestamptz; last_in timestamptz; ref timestamptz; hrs int;
begin
  select value into cfg from settings where key = 'webhook_silence';
  if cfg is null or (cfg ->> 'enabled')::boolean is not true then return null; end if;
  tz := cfg ->> 'tz'; hrs := (cfg ->> 'hours')::int;
  loc := p_now at time zone tz;
  if not (cfg -> 'days') @> to_jsonb(extract(isodow from loc)::int) then return null; end if;
  if exists (select 1 from alert_holidays where day = loc::date) then return null; end if;
  if loc::time < (cfg ->> 'start')::time or loc::time >= (cfg ->> 'end')::time then return null; end if;
  win_start := (date_trunc('day', loc) + (cfg ->> 'start')::time) at time zone tz;
  select max(created_at) into last_in from messages where direction = 'in' and created_at <= p_now;
  ref := greatest(coalesce(last_in, '-infinity'), win_start);
  if p_now - ref >= make_interval(hours => hrs) then
    return 'No inbound WhatsApp message for ' || hrs || ' hours during working hours'
      || case when last_in is null then ' (none ever received).' else ' (last at ' || to_char(last_in at time zone tz, 'YYYY-MM-DD HH24:MI') || ' local time).' end
      || ' The webhook may be disconnected: check the Meta app webhook subscription and the number.';
  end if;
  return null;
end $$;

-- 3. Scheduled purge call outcome. pg_net keeps responses only a few hours, so the result is copied into settings
-- (purge_last_request) the first time it is seen, and the alert reads the copy.
create or replace function run_scheduled_purge() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare sch jsonb; sec text; base text; req bigint;
begin
  select value into sch from settings where key = 'purge_schedule';
  if sch is null or (sch ->> 'enabled')::boolean is not true then return; end if;
  if (sch ->> 'hour_utc')::int <> extract(hour from now() at time zone 'utc')::int then return; end if;
  if not exists (select 1 from settings where key = 'retention_years' and jsonb_typeof(value) = 'number') then return; end if;
  select decrypted_secret into sec from vault.decrypted_secrets where name = 'purge_cron_secret';
  select value #>> '{}' into base from settings where key = 'project_url';
  if sec is null or base is null then raise warning 'scheduled purge skipped: secret or project_url missing'; return; end if;
  req := net.http_post(
    url := base || '/functions/v1/retention-purge',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', sec),
    body := jsonb_build_object('confirm', 'PURGE'),
    timeout_milliseconds := 120000);
  insert into settings (key, value) values ('purge_last_request', jsonb_build_object('id', req, 'at', now()))
  on conflict (key) do update set value = excluded.value, updated_at = now();
end $$;

create function purge_outcome_refresh() returns void
language sql security definer set search_path = public as $$
  update settings s
     set value = s.value || jsonb_build_object('checked', true, 'status', r.status_code, 'timed_out', coalesce(r.timed_out, false), 'error', r.error_msg),
         updated_at = now()
    from net._http_response r
   where s.key = 'purge_last_request' and (s.value ->> 'checked') is null and r.id = (s.value ->> 'id')::bigint
$$;
revoke execute on function purge_outcome_refresh() from public, anon, authenticated;

-- alert_sync: refresh the purge outcome first.
create or replace function alert_sync() returns jsonb
language plpgsql security definer set search_path = public as $$
declare scan jsonb; kinds text[]; rec jsonb := '[]'; send jsonb; r record; cur jsonb;
begin
  perform purge_outcome_refresh();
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

-- alert_scan: same as before plus the purge call outcome.
create or replace function alert_scan() returns table (kind text, detail text)
language plpgsql stable security definer set search_path = public as $$
declare n bigint; yrs int; last_m3 record; last_ok timestamptz; sil text; pr jsonb;
begin
  select count(*) into n from webhook_events
    where received_at > now() - interval '24 hours' and (error is not null or (processed_at is null and received_at < now() - interval '2 minutes'));
  if n > 0 then kind := 'webhook_failing'; detail := n || ' WhatsApp events failed to process in the last 24 h. Raw payloads are kept.'; return next; end if;

  sil := alert_silence_check(now());
  if sil is not null then kind := 'webhook_silent'; detail := sil; return next; end if;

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

  select (value #>> '{}')::int into yrs from settings where key = 'retention_years' and jsonb_typeof(value) = 'number';
  if yrs is not null and (select (value ->> 'enabled')::boolean from settings where key = 'purge_schedule') is true
     and coalesce((select max(ran_at) from purge_log), '-infinity') < now() - interval '36 hours'
     and exists (select 1 from messages m where m.created_at < now() - make_interval(years => yrs) and not exists (
           select 1 from media md join proofs p on p.media_id = md.id where md.message_id = m.id and p.status in ('new', 'in_review'))) then
    kind := 'purge_stalled'; detail := 'Automatic purge is on but messages past the retention period are still stored and no purge ran in 36 h.'; return next;
  end if;

  -- The last scheduled purge call was refused or failed (wrong or missing secret, function error, timeout).
  select value into pr from settings where key = 'purge_last_request';
  if pr is not null and pr ->> 'checked' = 'true'
     and (coalesce((pr ->> 'timed_out')::boolean, false) or pr ->> 'error' is not null or coalesce((pr ->> 'status')::int, 0) >= 400) then
    kind := 'purge_call_failed';
    detail := 'The last scheduled purge call at ' || to_char((pr ->> 'at')::timestamptz at time zone 'utc', 'YYYY-MM-DD HH24:MI') || ' UTC failed ('
      || coalesce('HTTP ' || (pr ->> 'status'), pr ->> 'error', 'timed out') || '). Check the PURGE_CRON_SECRET function secret.';
    return next;
  end if;
end $$;
