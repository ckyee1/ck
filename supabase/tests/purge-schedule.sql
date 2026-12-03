-- Phase 10 tests: scheduled purge settings and guards. One transaction, rolled back.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/purge-schedule.sql
begin;

create function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin execute q; return false; exception when others then return true; end $$;
create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
create function pg_temp.assert(ok boolean, msg text) returns void language plpgsql as $$
begin if not ok then raise exception 'FAILED: %', msg; end if; end $$;

insert into auth.users (id, email, aud, role, instance_id) values
  ('00000000-0000-0000-0000-00000000a0a1', 'agent10@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-00000000a0a2', 'admin10@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update profiles set active = true where user_id = '00000000-0000-0000-0000-00000000a0a1';
update profiles set active = true, role = 'admin' where user_id = '00000000-0000-0000-0000-00000000a0a2';

select pg_temp.assert(exists (select 1 from cron.job where jobname = 'scheduled-purge'), 'cron job is registered');
select pg_temp.assert((select value ->> 'enabled' from settings where key = 'purge_schedule') = 'false', 'schedule is off by default');
select pg_temp.assert(exists (select 1 from vault.secrets where name = 'purge_cron_secret'), 'cron secret exists');

select pg_temp.as_user('00000000-0000-0000-0000-00000000a0a1');
select pg_temp.assert(pg_temp.fails('select set_purge_schedule(true, 3)'), 'agent cannot change schedule');
select pg_temp.assert(pg_temp.fails('select run_scheduled_purge()'), 'signed-in user cannot run scheduled purge');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-00000000a0a2');
delete from settings where key = 'retention_years';
select pg_temp.assert(pg_temp.fails('select set_purge_schedule(true, 3)'), 'cannot enable without retention period');
select pg_temp.assert(pg_temp.fails('select set_purge_schedule(false, 24)'), 'hour above 23 refused');
select set_retention_years(7);
select set_purge_schedule(true, 3);
select pg_temp.assert((select value ->> 'hour_utc' from settings where key = 'purge_schedule') = '3', 'schedule saved');
select set_purge_schedule(false, 3);
reset role;

-- disabled schedule: running it does nothing and does not fail
select run_scheduled_purge();

select 'PURGE SCHEDULE PASSED' as result;
rollback;
