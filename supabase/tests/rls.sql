-- RLS smoke tests. Run against a dev database as the postgres user:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rls.sql
-- Everything runs in one transaction and rolls back. Raises on the first failed assertion.
begin;

create function pg_temp.fails(q text) returns boolean language plpgsql as $$
begin
  execute q;
  return false;
exception when others then
  return true;
end $$;

create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.assert(ok boolean, msg text) returns void language plpgsql as $$
begin
  if not ok then raise exception 'FAILED: %', msg; end if;
end $$;

-- Fixtures (as postgres) ---------------------------------------------------
insert into auth.users (id, email, aud, role, instance_id) values
  ('00000000-0000-0000-0000-0000000000a1', 'agent@test.local',    'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000000a2', 'admin@test.local',    'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000000a3', 'inactive@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');

update profiles set active = true where user_id = '00000000-0000-0000-0000-0000000000a1';
update profiles set active = true, role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000a2';

insert into contacts (id, phone) values ('00000000-0000-0000-0000-0000000000c1', '+60120000001');
insert into conversations (id, contact_id) values
  ('00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000c1');
insert into messages (id, conversation_id, direction, status, body) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000d1', 'in', 'received', 'hello');

-- anon -----------------------------------------------------------------------
set local role anon;
select pg_temp.assert(pg_temp.fails('select * from public.messages'), 'anon cannot read messages');
select pg_temp.assert(pg_temp.fails('select * from public.profiles'), 'anon cannot read profiles');
reset role;

-- inactive user --------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a3');
select pg_temp.assert((select count(*) from conversations where id = '00000000-0000-0000-0000-0000000000d1') = 0, 'inactive user sees no conversations');
select pg_temp.assert((select count(*) from profiles where user_id <> '00000000-0000-0000-0000-0000000000a3') = 0, 'inactive user sees only own profile');
select pg_temp.assert((select count(*) from messages) = 0, 'inactive user sees no messages');
select pg_temp.assert((select count(*) from proof_queue) = 0, 'inactive user sees no proofs');
select pg_temp.assert((select count(*) from m3_customers) = 0, 'inactive user sees no customers');
reset role;

-- agent ----------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.assert((select count(*) from conversations where id = '00000000-0000-0000-0000-0000000000d1') = 1, 'agent reads conversations');
select pg_temp.assert((select count(*) from messages where id = '00000000-0000-0000-0000-0000000000e1') = 1, 'agent reads messages');
select pg_temp.assert(pg_temp.fails('update public.messages set body = ''x'' where true'), 'agent cannot edit messages');
select pg_temp.assert(pg_temp.fails('delete from public.messages'), 'agent cannot delete messages');
select pg_temp.assert(pg_temp.fails('insert into public.messages (conversation_id, direction, status) values (''00000000-0000-0000-0000-0000000000d1'', ''out'', ''sending'')'), 'agent cannot insert messages directly');
select pg_temp.assert((select count(*) from audit_log) = 0, 'agent cannot read audit log');
select pg_temp.assert(pg_temp.fails('delete from public.audit_log'), 'agent cannot delete audit log');
update profiles set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000a1';
select pg_temp.assert((select role from profiles where user_id = '00000000-0000-0000-0000-0000000000a1') = 'agent', 'agent cannot self-promote');
select pg_temp.assert((select count(*) from settings) >= 0, 'agent can read settings table');
select pg_temp.assert(pg_temp.fails('insert into public.settings (key, value) values (''x'', ''1'')') or
                      (select count(*) from settings where key = 'x') = 0, 'agent cannot write settings');
select pg_temp.assert((select count(*) from wa_templates where approval_state <> 'approved') = 0, 'agent sees only approved templates');
select pg_temp.assert((select count(*) from health_checks) = 0, 'agent cannot read health checks');
select pg_temp.assert((select count(*) from purge_log) = 0, 'agent cannot read purge log');
reset role;

-- admin ----------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
update profiles set active = false where user_id = '00000000-0000-0000-0000-0000000000a3';
select pg_temp.assert((select count(*) from audit_log where entity = 'profiles') > 0, 'admin sees audit rows');
select pg_temp.assert((select count(*) from profiles) >= 3, 'admin sees all profiles');
select pg_temp.assert(pg_temp.fails('delete from public.audit_log'), 'admin cannot delete audit log');
reset role;

-- assignment (Phase 4) -----------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
update conversations set assignee = '00000000-0000-0000-0000-0000000000a2' where id = '00000000-0000-0000-0000-0000000000d1';
select pg_temp.assert((select assignee from conversations where id = '00000000-0000-0000-0000-0000000000d1') is null, 'agent cannot update conversations directly');
select claim_conversation('00000000-0000-0000-0000-0000000000d1');
select pg_temp.assert((select assignee from conversations where id = '00000000-0000-0000-0000-0000000000d1') = '00000000-0000-0000-0000-0000000000a1', 'agent can claim unassigned');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select claim_conversation('00000000-0000-0000-0000-0000000000d1');
select pg_temp.assert((select assignee from conversations where id = '00000000-0000-0000-0000-0000000000d1') = '00000000-0000-0000-0000-0000000000a2', 'admin can take over');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.assert(pg_temp.fails('select claim_conversation(''00000000-0000-0000-0000-0000000000d1'')'), 'agent cannot take over');
select pg_temp.assert(pg_temp.fails('select assign_conversation(''00000000-0000-0000-0000-0000000000d1'', null)'), 'agent cannot assign');
reset role;

-- M3 import and linking (Phase 5) -------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.assert(pg_temp.fails('select import_m3(''[]'', ''[]'')'), 'agent cannot import');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a2');
select pg_temp.assert(
  (import_m3(
    '[{"account":"T-1","name":"Test Co","phone":"012-345 6789"},{"account":"T-2","name":"Other Co","phone":"+60 12-345 6789"}]',
    '[{"invoice_no":"T-INV-1","account":"T-1","due_date":"2026-12-15","total":"100.50"},{"invoice_no":"T-INV-X","account":"NOPE","total":"5"}]'
  ) ->> 'skipped') = '1', 'import upserts and skips unknown account');
select pg_temp.assert((import_m3('[{"account":"","name":"x"}]', '[]') ->> 'ok') = 'false', 'bad file reports failure');
select pg_temp.assert((select count(*) from m3_sync_runs where status = 'failed') >= 1, 'failed run is recorded');
select pg_temp.assert((select count(*) from m3_customers where account in ('T-1', 'T-2')) = 2, 'good rows survive a later bad import');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000a1');
select pg_temp.assert((select count(*) from find_customers(null, '60123456789') where phone_match and account in ('T-1', 'T-2')) = 2, 'phone match finds both accounts (local and +60 formats)');
select pg_temp.assert((select status from m3_invoice_status where invoice_no = 'T-INV-1') = 'unpaid', 'new invoice is unpaid');
select link_contact('00000000-0000-0000-0000-0000000000c1', (select id from m3_customers where account = 'T-1'));
select link_contact('00000000-0000-0000-0000-0000000000c1', (select id from m3_customers where account = 'T-2'));
select pg_temp.assert((select count(*) from contact_customer_links where contact_id = '00000000-0000-0000-0000-0000000000c1') = 2, 'relink keeps history');
select pg_temp.assert((select count(*) from contact_customer_links where contact_id = '00000000-0000-0000-0000-0000000000c1' and unlinked_at is null) = 1, 'one active link');
update contact_customer_links set unlinked_at = null where contact_id = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.assert((select count(*) from contact_customer_links where contact_id = '00000000-0000-0000-0000-0000000000c1' and unlinked_at is not null) = 1, 'links cannot be edited directly');
reset role;

-- table owner too ------------------------------------------------------------
select pg_temp.assert(pg_temp.fails('delete from public.audit_log'), 'audit log append-only even for owner');
select pg_temp.assert(pg_temp.fails('update public.audit_log set action = ''x'''), 'audit log immutable even for owner');
select pg_temp.assert(pg_temp.fails('truncate public.audit_log'), 'audit log cannot be truncated');

do $$ begin raise notice 'RLS tests passed'; end $$;
rollback;
