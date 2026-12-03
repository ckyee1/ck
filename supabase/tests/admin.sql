-- Phase 7 tests: admin guards, retention preview and purge functions. Runs in one transaction and rolls back.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/admin.sql
-- Assumes no real messages older than 2 years exist (true for a fresh project).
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
  ('00000000-0000-0000-0000-0000000000c1', 'q-agent@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000000c2', 'q-admin@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update profiles set active = true where user_id = '00000000-0000-0000-0000-0000000000c1';
update profiles set active = true, role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000c2';

select pg_temp.assert((select email from profiles where user_id = '00000000-0000-0000-0000-0000000000c1') = 'q-agent@test.local', 'new profile stores the email');

-- agent is locked out of admin functions -----------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c1');
select pg_temp.assert(pg_temp.fails('select retention_preview()'), 'agent cannot preview retention');
select pg_temp.assert(pg_temp.fails('select set_retention_years(3)'), 'agent cannot set retention');
select pg_temp.assert(pg_temp.fails('select health_snapshot()'), 'agent cannot read health');
select pg_temp.assert(pg_temp.fails('select purge_candidates(now(), 10)'), 'agent cannot call purge_candidates');
select pg_temp.assert(pg_temp.fails('select purge_delete(array[]::uuid[])'), 'agent cannot call purge_delete');
select pg_temp.assert(pg_temp.fails('select purge_finish(null, 0, 0, now())'), 'agent cannot call purge_finish');
reset role;

-- admin guard rails -----------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.assert(pg_temp.fails('update profiles set active = false where user_id = ''00000000-0000-0000-0000-0000000000c2'''), 'admin cannot deactivate self');
select pg_temp.assert(pg_temp.fails('update profiles set role = ''agent'' where user_id = ''00000000-0000-0000-0000-0000000000c2'''), 'admin cannot demote self');
update profiles set role = 'finance_lead' where user_id = '00000000-0000-0000-0000-0000000000c1';
select pg_temp.assert((select role from profiles where user_id = '00000000-0000-0000-0000-0000000000c1') = 'finance_lead', 'admin can change another user''s role');
select pg_temp.assert((retention_preview() ->> 'years') is null, 'retention starts unset');
select pg_temp.assert((retention_preview() ->> 'messages')::int = 0, 'nothing due while unset');
select pg_temp.assert(pg_temp.fails('select set_retention_years(0)'), 'retention below 1 year refused');
select pg_temp.assert(pg_temp.fails('select set_retention_years(51)'), 'retention above 50 years refused');
select set_retention_years(2);
select pg_temp.assert((retention_preview() ->> 'years')::int = 2, 'retention saved');
select pg_temp.assert((health_snapshot() ->> 'files')::int >= 0, 'admin reads health');
reset role;
select pg_temp.assert((select count(*) from audit_log where entity = 'settings' and entity_id = 'retention_years') >= 1, 'retention change is audited');

-- fixtures: old messages ---------------------------------------------------------------------------------
insert into contacts (id, phone) values ('00000000-0000-0000-0000-0000000000d9', '+60180000009');
insert into conversations (id, contact_id) values ('00000000-0000-0000-0000-0000000000da', '00000000-0000-0000-0000-0000000000d9');
insert into messages (id, conversation_id, direction, status, type, created_at) values
  ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000da', 'in', 'received', 'image', now() - interval '3 years'),  -- handled proof: purgeable
  ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000da', 'in', 'received', 'image', now() - interval '3 years'),  -- open proof: held back
  ('00000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-0000000000da', 'out', 'sent', 'template', now() - interval '3 years'), -- old reply referenced by the open proof
  ('00000000-0000-0000-0000-0000000000e4', '00000000-0000-0000-0000-0000000000da', 'in', 'received', 'text', now() - interval '1 day');     -- recent: kept
insert into media (id, message_id, storage_path, mime, size_bytes) values
  ('00000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-0000000000e1', 'old/1.jpg', 'image/jpeg', 1000),
  ('00000000-0000-0000-0000-0000000000f2', '00000000-0000-0000-0000-0000000000e2', 'old/2.jpg', 'image/jpeg', 500);
insert into m3_customers (id, account, name) values ('00000000-0000-0000-0000-0000000000b9', 'Q-1', 'Old Co');
insert into m3_invoices (id, customer_id, invoice_no, total) values ('00000000-0000-0000-0000-0000000000b8', '00000000-0000-0000-0000-0000000000b9', 'Q-INV-1', 50);
update proofs set status = 'verified', amount = 50 where media_id = '00000000-0000-0000-0000-0000000000f1';
insert into proof_allocations (proof_id, invoice_id, amount)
  select id, '00000000-0000-0000-0000-0000000000b8', 50 from proofs where media_id = '00000000-0000-0000-0000-0000000000f1';
update proofs set reject_message_id = '00000000-0000-0000-0000-0000000000e3' where media_id = '00000000-0000-0000-0000-0000000000f2';
insert into webhook_events (received_at, payload) values (now() - interval '3 years', '{}'), (now(), '{}');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000c2');
select pg_temp.assert((retention_preview() ->> 'messages')::int = 2, 'two old messages are due (handled slip and old reply)');
select pg_temp.assert((retention_preview() ->> 'files')::int = 1, 'one file is due');
select pg_temp.assert((retention_preview() ->> 'blocked')::int = 1, 'message with an open proof is held back');
reset role;

-- purge (service-role functions, run as table owner) ---------------------------------------------------------
select pg_temp.assert((select count(*) from purge_candidates(now() - interval '2 years', 100)) = 2, 'candidates exclude the open proof and recent messages');
select pg_temp.assert((select paths from purge_candidates(now() - interval '2 years', 100) where message_id = '00000000-0000-0000-0000-0000000000e1') = array['old/1.jpg'], 'candidate lists its file path');
select purge_delete(array['00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e3']::uuid[]);
select pg_temp.assert((select count(*) from messages where id in ('00000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-0000000000e3')) = 0, 'purged messages are gone');
select pg_temp.assert((select count(*) from proof_allocations where invoice_id = '00000000-0000-0000-0000-0000000000b8') = 0, 'their allocations are gone');
select pg_temp.assert((select count(*) from proofs where media_id = '00000000-0000-0000-0000-0000000000f1') = 0, 'their proof is gone');
select pg_temp.assert((select count(*) from proofs where media_id = '00000000-0000-0000-0000-0000000000f2' and reject_message_id is null) = 1, 'surviving proof loses the link to the purged reply');
select pg_temp.assert((select count(*) from messages where id in ('00000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-0000000000e4')) = 2, 'held-back and recent messages stay');
select purge_finish('00000000-0000-0000-0000-0000000000c2', 2, 1, now() - interval '2 years');
select pg_temp.assert((select count(*) from purge_log where messages_deleted = 2) = 1, 'purge is logged');
select pg_temp.assert((select count(*) from audit_log where action = 'PURGE') = 1, 'purge is audited');
select pg_temp.assert((select count(*) from webhook_events where received_at < now() - interval '2 years') = 0, 'old raw payloads are purged');
select pg_temp.assert((select count(*) from webhook_events where received_at > now() - interval '1 day') >= 1, 'recent raw payloads stay');

do $$ begin raise notice 'Admin tests passed'; end $$;
rollback;
