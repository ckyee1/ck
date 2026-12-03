-- Phase 11 tests: failure alerts. One transaction, rolled back.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/alerts.sql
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
create function pg_temp.has_kind(j jsonb, k text) returns boolean language sql as
  $$ select exists (select 1 from jsonb_array_elements(j) x where x ->> 'kind' = k) $$;

insert into auth.users (id, email, aud, role, instance_id) values
  ('00000000-0000-0000-0000-00000000b0a1', 'agent11@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-00000000b0a2', 'admin11@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update profiles set active = true where user_id = '00000000-0000-0000-0000-00000000b0a1';
update profiles set active = true, role = 'admin' where user_id = '00000000-0000-0000-0000-00000000b0a2';

delete from alerts;
delete from webhook_events;
insert into webhook_events (payload, error) values ('{}', 'boom');

-- new failure opens an alert and is queued to send
create temp table r1 as select alert_sync() as j;
select pg_temp.assert(pg_temp.has_kind((select j -> 'send' from r1), 'webhook_failing'), 'new failure is queued to send');
select pg_temp.assert((select count(*) from alerts where kind = 'webhook_failing' and resolved_at is null) = 1, 'one open alert');

-- once notified it is not sent again...
select alert_mark_notified('{webhook_failing}');
select pg_temp.assert(not pg_temp.has_kind((alert_sync() -> 'send'), 'webhook_failing'), 'notified alert not re-sent');
select pg_temp.assert((select count(*) from alerts where kind = 'webhook_failing') = 1, 'still one row after repeat scan');

-- ...until 6 hours pass
update alerts set notified_at = now() - interval '7 hours' where kind = 'webhook_failing';
select pg_temp.assert(pg_temp.has_kind((alert_sync() -> 'send'), 'webhook_failing'), 'reminder after 6 h');

-- fixed: resolves and reports recovery
select alert_mark_notified('{webhook_failing}');
update webhook_events set error = null, processed_at = now();
create temp table r2 as select alert_sync() as j;
select pg_temp.assert(pg_temp.has_kind((select j -> 'recovered' from r2), 'webhook_failing'), 'recovery reported');
select pg_temp.assert((select count(*) from alerts where kind = 'webhook_failing' and resolved_at is null) = 0, 'alert resolved');

-- a failure that comes back opens a fresh alert
update webhook_events set error = 'again', processed_at = null;
select pg_temp.assert(pg_temp.has_kind((alert_sync() -> 'send'), 'webhook_failing'), 'repeat failure alerts again');
select pg_temp.assert((select count(*) from alerts where kind = 'webhook_failing') = 2, 'history kept as separate rows');

-- failed reply in the last hour
insert into contacts (id, phone) values ('00000000-0000-0000-0000-00000000b0c1', '+60190011001');
insert into conversations (id, contact_id) values ('00000000-0000-0000-0000-00000000b0d1', '00000000-0000-0000-0000-00000000b0c1');
insert into messages (conversation_id, direction, status, body, error) values ('00000000-0000-0000-0000-00000000b0d1', 'out', 'failed', 'x', 'bad token');
select pg_temp.assert(pg_temp.has_kind((alert_sync() -> 'send'), 'send_failing'), 'failed send alerts');

-- access
select pg_temp.as_user('00000000-0000-0000-0000-00000000b0a1');
select pg_temp.assert((select count(*) from alerts) = 0, 'agent cannot read alerts');
select pg_temp.assert(pg_temp.fails('select set_alert_email(''a@b.co'')'), 'agent cannot set alert email');
select pg_temp.assert(pg_temp.fails('select alert_sync()'), 'agent cannot run sync');
select pg_temp.assert(pg_temp.fails('select run_alert_check()'), 'agent cannot run check');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000b0a2');
select pg_temp.assert((select count(*) from alerts) > 0, 'admin reads alerts');
select pg_temp.assert(pg_temp.fails('select set_alert_email(''not an email'')'), 'bad email refused');
select set_alert_email('owner@example.com');
select pg_temp.assert((select value #>> '{}' from settings where key = 'alert_email') = 'owner@example.com', 'email saved');
select set_alert_email('  ');
select pg_temp.assert((select jsonb_typeof(value) from settings where key = 'alert_email') = 'null', 'blank clears email');
select pg_temp.assert(pg_temp.fails('select alert_sync()'), 'admin cannot call sync directly');
select pg_temp.assert(pg_temp.fails('insert into alerts (kind, detail) values (''x'', ''y'')'), 'admin cannot write alerts');
reset role;

-- no email set: the check records and does not fail
select run_alert_check();

select pg_temp.assert(exists (select 1 from cron.job where jobname = 'alert-check'), 'cron job is registered');

-- silent webhook (Phase 12). Fixed clock: Monday 2026-12-07 and Saturday 2026-12-12, Malaysia time.
select pg_temp.assert(alert_silence_check('2026-12-07 11:30+08') is null, 'silence check is off by default');
select pg_temp.as_user('00000000-0000-0000-0000-00000000b0a1');
select pg_temp.assert(pg_temp.fails('select set_webhook_silence(true, 2)'), 'agent cannot change silence alert');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-00000000b0a2');
select pg_temp.assert(pg_temp.fails('select set_webhook_silence(true, 0)'), 'hours below 1 refused');
select set_webhook_silence(true, 2);
reset role;
delete from messages where direction = 'in';
select pg_temp.assert(alert_silence_check('2026-12-07 10:00+08') is null, 'under 2 h since window opened: fine');
select pg_temp.assert(alert_silence_check('2026-12-07 11:30+08') is not null, 'no message since window opened: alert');
select pg_temp.assert(alert_silence_check('2026-12-07 08:30+08') is null, 'before working hours: fine');
select pg_temp.assert(alert_silence_check('2026-12-07 18:30+08') is null, 'after working hours: fine');
select pg_temp.assert(alert_silence_check('2026-12-12 12:00+08') is null, 'Saturday: fine');
insert into messages (conversation_id, direction, status, body, created_at)
  values ('00000000-0000-0000-0000-00000000b0d1', 'in', 'received', 'hi', '2026-12-07 11:00+08');
select pg_temp.assert(alert_silence_check('2026-12-07 11:30+08') is null, 'recent message: fine');
select pg_temp.assert(alert_silence_check('2026-12-07 13:30+08') is not null, 'silent 2.5 h after last message: alert');
delete from messages where direction = 'in';
insert into messages (conversation_id, direction, status, body, created_at)
  values ('00000000-0000-0000-0000-00000000b0d1', 'in', 'received', 'old', '2026-12-04 17:00+08');
select pg_temp.assert(alert_silence_check('2026-12-07 09:30+08') is null, 'overnight and weekend gap does not alert at opening');
select 'ALERTS PASSED' as result;
rollback;
