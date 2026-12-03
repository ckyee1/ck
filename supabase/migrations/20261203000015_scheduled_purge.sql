-- Phase 10: scheduled purge. Off by default. When an admin turns it on, pg_cron checks hourly and, in the chosen
-- UTC hour, calls the retention-purge edge function with a shared secret. Nothing runs unless retention_years is set.
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

insert into settings (key, value) values
  ('purge_schedule', '{"enabled": false, "hour_utc": 19}'),             -- 19:00 UTC = 03:00 Malaysia
  ('project_url', '"https://eqccequskuqchwiufkgq.supabase.co"')
on conflict (key) do nothing;

-- Shared secret, generated here and never shown. The admin copies it into the PURGE_CRON_SECRET function secret.
select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'purge_cron_secret', 'shared with retention-purge')
where not exists (select 1 from vault.secrets where name = 'purge_cron_secret');

create function set_purge_schedule(p_enabled boolean, p_hour_utc int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'not allowed'; end if;
  if p_hour_utc is null or p_hour_utc < 0 or p_hour_utc > 23 then raise exception 'hour must be 0 to 23'; end if;
  if p_enabled and not exists (select 1 from settings where key = 'retention_years' and jsonb_typeof(value) = 'number') then
    raise exception 'set the retention period first';
  end if;
  insert into settings (key, value, updated_by)
  values ('purge_schedule', jsonb_build_object('enabled', p_enabled, 'hour_utc', p_hour_utc), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
end $$;
revoke execute on function set_purge_schedule(boolean, int) from public, anon;
grant execute on function set_purge_schedule(boolean, int) to authenticated;

-- Called hourly by pg_cron. Does nothing unless enabled, the hour matches and a retention period is set.
create function run_scheduled_purge() returns void
language plpgsql security definer set search_path = public, extensions as $$
declare sch jsonb; sec text; base text;
begin
  select value into sch from settings where key = 'purge_schedule';
  if sch is null or (sch ->> 'enabled')::boolean is not true then return; end if;
  if (sch ->> 'hour_utc')::int <> extract(hour from now() at time zone 'utc')::int then return; end if;
  if not exists (select 1 from settings where key = 'retention_years' and jsonb_typeof(value) = 'number') then return; end if;
  select decrypted_secret into sec from vault.decrypted_secrets where name = 'purge_cron_secret';
  select value #>> '{}' into base from settings where key = 'project_url';
  if sec is null or base is null then raise warning 'scheduled purge skipped: secret or project_url missing'; return; end if;
  perform net.http_post(
    url := base || '/functions/v1/retention-purge',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', sec),
    body := jsonb_build_object('confirm', 'PURGE'),
    timeout_milliseconds := 120000);
end $$;
revoke execute on function run_scheduled_purge() from public, anon, authenticated;

select cron.unschedule('scheduled-purge') where exists (select 1 from cron.job where jobname = 'scheduled-purge');
select cron.schedule('scheduled-purge', '0 * * * *', 'select public.run_scheduled_purge()');
