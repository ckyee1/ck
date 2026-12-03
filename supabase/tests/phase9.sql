-- Phase 9 tests: text search, reopen proof, contact erasure. One transaction, rolled back.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/phase9.sql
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
  ('00000000-0000-0000-0000-0000000009a1', 'agent9@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000009a2', 'lead9@test.local',  'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000009a3', 'admin9@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update profiles set active = true where user_id = '00000000-0000-0000-0000-0000000009a1';
update profiles set active = true, role = 'finance_lead' where user_id = '00000000-0000-0000-0000-0000000009a2';
update profiles set active = true, role = 'admin' where user_id = '00000000-0000-0000-0000-0000000009a3';

-- two contacts: c1 pays (verified proof), c2 only chats
insert into contacts (id, phone) values
  ('00000000-0000-0000-0000-0000000009c1', '+60190009001'),
  ('00000000-0000-0000-0000-0000000009c2', '+60190009002');
insert into conversations (id, contact_id) values
  ('00000000-0000-0000-0000-0000000009d1', '00000000-0000-0000-0000-0000000009c1'),
  ('00000000-0000-0000-0000-0000000009d2', '00000000-0000-0000-0000-0000000009c2');
insert into messages (id, conversation_id, direction, status, body) values
  ('00000000-0000-0000-0000-0000000009e1', '00000000-0000-0000-0000-0000000009d1', 'in', 'received', 'slip for the zebra order'),
  ('00000000-0000-0000-0000-0000000009e2', '00000000-0000-0000-0000-0000000009d2', 'in', 'received', 'hello there');
insert into media (id, message_id, storage_path, mime, size_bytes, sha256) values
  ('00000000-0000-0000-0000-0000000009f1', '00000000-0000-0000-0000-0000000009e1', 'p9/one', 'image/jpeg', 1000, 'h9one');

select pg_temp.as_user('00000000-0000-0000-0000-0000000009a3');
select import_m3('[{"account":"P9-1","name":"Nine Co","phone":"019 0009001"}]',
                 '[{"invoice_no":"P9-INV-1","account":"P9-1","due_date":"2026-12-15","total":"100"}]');
reset role;

-- text search ---------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
select pg_temp.assert((select count(*) from search_messages('zebra', null, null, false)) = 1, 'search finds message text');
select pg_temp.assert((select count(*) from search_messages('ZEBRA', null, null, false)) = 1, 'text search ignores case');
select pg_temp.assert((select count(*) from search_messages('no-such-word-xyz', null, null, false)) = 0, 'search finds nothing for unknown text');
reset role;

-- verify then reopen --------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
select link_contact('00000000-0000-0000-0000-0000000009c1', (select id from m3_customers where account = 'P9-1'));
select claim_proof(id) from proofs where media_id = '00000000-0000-0000-0000-0000000009f1';
select save_proof_fields(id, 100, current_date, 'REF9') from proofs where media_id = '00000000-0000-0000-0000-0000000009f1';
select verify_proof(p.id, jsonb_build_array(jsonb_build_object('invoice_id', i.id, 'amount', 100)), null)
  from proofs p, m3_invoices i where p.media_id = '00000000-0000-0000-0000-0000000009f1' and i.invoice_no = 'P9-INV-1';
select pg_temp.assert((select status from m3_invoice_status where invoice_no = 'P9-INV-1') = 'verified', 'invoice verified');
select pg_temp.assert(pg_temp.fails('select reopen_proof((select id from proofs where media_id = ''00000000-0000-0000-0000-0000000009f1''), ''oops'')'), 'agent cannot reopen');
reset role;

select pg_temp.as_user('00000000-0000-0000-0000-0000000009a2');
select pg_temp.assert(pg_temp.fails('select reopen_proof((select id from proofs where media_id = ''00000000-0000-0000-0000-0000000009f1''), '' '')'), 'reopen needs a reason');
select reopen_proof((select id from proofs where media_id = '00000000-0000-0000-0000-0000000009f1'), 'wrong invoice');
select pg_temp.assert((select status from proofs where media_id = '00000000-0000-0000-0000-0000000009f1') = 'new', 'proof back to new');
select pg_temp.assert((select status from m3_invoice_status where invoice_no = 'P9-INV-1') = 'unpaid', 'invoice unpaid again');
select pg_temp.assert(pg_temp.fails('select reopen_proof((select id from proofs where media_id = ''00000000-0000-0000-0000-0000000009f1''), ''again'')'), 'cannot reopen an open proof');
reset role;
select pg_temp.assert((select count(*) from audit_log where action = 'REOPEN' and entity = 'proofs') = 1, 'reopen audited with snapshot');
select pg_temp.assert((select jsonb_array_length(before -> 'allocations') from audit_log where action = 'REOPEN') = 1, 'audit keeps removed allocation');

-- erase ---------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
select pg_temp.assert(pg_temp.fails('select subject_preview(''00000000-0000-0000-0000-0000000009c2'')'), 'agent cannot preview erase');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a3');
select pg_temp.assert((subject_preview('00000000-0000-0000-0000-0000000009c2') ->> 'messages') = '1', 'preview counts messages');
select pg_temp.assert(pg_temp.fails('select subject_erase(''00000000-0000-0000-0000-0000000009c2'', null)'), 'admin cannot call erase directly');
reset role;

-- re-verify c1 so it has a verified proof, then erase must refuse it
select pg_temp.as_user('00000000-0000-0000-0000-0000000009a1');
select claim_proof(id) from proofs where media_id = '00000000-0000-0000-0000-0000000009f1';
select verify_proof(p.id, jsonb_build_array(jsonb_build_object('invoice_id', i.id, 'amount', 100)), null)
  from proofs p, m3_invoices i where p.media_id = '00000000-0000-0000-0000-0000000009f1' and i.invoice_no = 'P9-INV-1';
reset role;
select pg_temp.assert(pg_temp.fails('select subject_erase(''00000000-0000-0000-0000-0000000009c1'', null)'), 'erase refused with verified proof');
select subject_erase('00000000-0000-0000-0000-0000000009c2', '00000000-0000-0000-0000-0000000009a3');
select pg_temp.assert((select count(*) from contacts where id = '00000000-0000-0000-0000-0000000009c2') = 0, 'contact erased');
select pg_temp.assert((select count(*) from messages where id = '00000000-0000-0000-0000-0000000009e2') = 0, 'messages erased');
select pg_temp.assert((select count(*) from contacts where id = '00000000-0000-0000-0000-0000000009c1') = 1, 'other contact untouched');
select pg_temp.assert((select count(*) from audit_log where action = 'ERASE') = 1, 'erase audited');

do $$ begin raise notice 'Phase 9 tests passed'; end $$;
rollback;
