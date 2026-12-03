-- Phase 12: alert when no inbound WhatsApp message arrives for a while during working hours.
-- Off by default (a staging or not-yet-live number is always silent). Window: Mon-Fri 09:00-18:00 Malaysia time, 2 h limit.
insert into settings (key, value) values
  ('webhook_silence', '{"enabled": false, "hours": 2, "days": [1,2,3,4,5], "start": "09:00", "end": "18:00", "tz": "Asia/Kuala_Lumpur"}')
on conflict (key) do nothing;

create function set_webhook_silence(p_enabled boolean, p_hours int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if p_hours is null or p_hours < 1 or p_hours > 12 then raise exception 'hours must be 1 to 12'; end if;
  update settings set value = jsonb_set(jsonb_set(value, '{enabled}', to_jsonb(p_enabled)), '{hours}', to_jsonb(p_hours)),
         updated_by = auth.uid(), updated_at = now()
   where key = 'webhook_silence';
end $$;
revoke execute on function set_webhook_silence(boolean, int) from public, anon;
grant execute on function set_webhook_silence(boolean, int) to authenticated;

-- Returns the alert text, or null when all is well. p_now is a parameter so tests can pick the clock.
-- Silence is measured from the later of the last inbound message and the start of today's window,
-- so an overnight gap never alerts at 09:00.
create function alert_silence_check(p_now timestamptz) returns text
language plpgsql stable security definer set search_path = public as $$
declare cfg jsonb; tz text; loc timestamp; win_start timestamptz; last_in timestamptz; ref timestamptz; hrs int;
begin
  select value into cfg from settings where key = 'webhook_silence';
  if cfg is null or (cfg ->> 'enabled')::boolean is not true then return null; end if;
  tz := cfg ->> 'tz'; hrs := (cfg ->> 'hours')::int;
  loc := p_now at time zone tz;
  if not (cfg -> 'days') @> to_jsonb(extract(isodow from loc)::int) then return null; end if;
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
revoke execute on function alert_silence_check(timestamptz) from public, anon, authenticated;

-- alert_scan: same as before plus the silence check.
create or replace function alert_scan() returns table (kind text, detail text)
language plpgsql stable security definer set search_path = public as $$
declare n bigint; yrs int; last_m3 record; last_ok timestamptz; sil text;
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
end $$;
