-- Phase 6 tests: proof detection, claim lock, verify, reject, duplicates. Runs in one transaction and rolls back.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/proofs.sql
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

-- Fixtures -------------------------------------------------------------------
insert into auth.users (id, email, aud, role, instance_id) values
  ('00000000-0000-0000-0000-0000000000b1', 'p-agent1@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000000b2', 'p-agent2@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000'),
  ('00000000-0000-0000-0000-0000000000b3', 'p-admin@test.local',  'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update profiles set active = true where user_id in ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000b2');
update profiles set active = true, role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000b3';

insert into contacts (id, phone) values
  ('00000000-0000-0000-0000-0000000000f1', '+60190000001'),
  ('00000000-0000-0000-0000-0000000000f2', '+60190000002');
insert into conversations (id, contact_id) values
  ('00000000-0000-0000-0000-0000000000f3', '00000000-0000-0000-0000-0000000000f1'),
  ('00000000-0000-0000-0000-0000000000f4', '00000000-0000-0000-0000-0000000000f2');
insert into messages (id, conversation_id, direction, status, type) values
  ('00000000-0000-0000-0000-0000000000f5', '00000000-0000-0000-0000-0000000000f3', 'in', 'received', 'image'),
  ('00000000-0000-0000-0000-0000000000f6', '00000000-0000-0000-0000-0000000000f3', 'in', 'received', 'image'),
  ('00000000-0000-0000-0000-0000000000f7', '00000000-0000-0000-0000-0000000000f3', 'in', 'received', 'document'),
  ('00000000-0000-0000-0000-0000000000f8', '00000000-0000-0000-0000-0000000000f3', 'in', 'received', 'document'),
  ('00000000-0000-0000-0000-0000000000f9', '00000000-0000-0000-0000-0000000000f4', 'out', 'sent', 'template');

select pg_temp.as_user('00000000-0000-0000-0000-0000000000b3');
select import_m3(
  '[{"account":"P-1","name":"Proof Co","phone":"019-000 0001"}]',
  '[{"invoice_no":"P-INV-1","account":"P-1","due_date":"2026-12-15","total":"100.50"},{"invoice_no":"P-INV-2","account":"P-1","due_date":"2026-12-20","total":"200"}]');
reset role;

-- 1. detection ---------------------------------------------------------------------
insert into media (id, message_id, storage_path, mime, size_bytes, sha256) values
  ('00000000-0000-0000-0000-0000000000a5', '00000000-0000-0000-0000-0000000000f5', 'p/1.jpg', 'image/jpeg', 10, 'same-hash'),
  ('00000000-0000-0000-0000-0000000000a6', '00000000-0000-0000-0000-0000000000f6', 'p/2.jpg', 'image/jpeg', 10, 'same-hash'),
  ('00000000-0000-0000-0000-0000000000a7', '00000000-0000-0000-0000-0000000000f7', 'p/3.pdf', 'application/pdf', 10, 'h3'),
  ('00000000-0000-0000-0000-0000000000a8', '00000000-0000-0000-0000-0000000000f8', 'p/4.txt', 'text/plain', 10, 'h4');
select pg_temp.assert((select count(*) from proofs where conversation_id = '00000000-0000-0000-0000-0000000000f3') = 3, 'images and PDFs become proofs, other files do not');

create temp table _ids as select
  (select id from proofs where media_id = '00000000-0000-0000-0000-0000000000a5') as p1,
  (select id from proofs where media_id = '00000000-0000-0000-0000-0000000000a6') as p2,
  (select id from proofs where media_id = '00000000-0000-0000-0000-0000000000a7') as p3,
  (select id from m3_invoices where invoice_no = 'P-INV-1') as i1,
  (select id from m3_invoices where invoice_no = 'P-INV-2') as i2;
grant select on _ids to authenticated;
update proofs set created_at = now() - interval '1 minute' where id = (select p1 from _ids); -- p1 arrived first

-- 2. clients cannot write proofs directly ---------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.assert(pg_temp.fails('update public.proofs set status = ''verified'''), 'agent cannot update proofs directly');
select pg_temp.assert(pg_temp.fails('insert into public.proof_allocations (proof_id, invoice_id, amount) select p.id, i.id, 1 from proofs p, m3_invoices i limit 1'), 'agent cannot insert allocations directly');
select pg_temp.assert((select count(*) from proof_queue where status = 'new') >= 3, 'agent reads the queue');

-- 3. unknown sender, duplicate flag -------------------------------------------------------
select pg_temp.assert((select bool_and(unknown_sender) from proof_queue where conversation_id = '00000000-0000-0000-0000-0000000000f3'), 'unlinked sender is flagged');
select pg_temp.assert((select count(*) from proof_queue where id = (select id from proofs where media_id = '00000000-0000-0000-0000-0000000000a6') and dup_of is not null) = 1, 'same file hash flags the later proof as duplicate');
select pg_temp.assert((select count(*) from proof_queue where id = (select id from proofs where media_id = '00000000-0000-0000-0000-0000000000a5') and dup_of is not null) = 0, 'the first proof is not flagged');
select link_contact('00000000-0000-0000-0000-0000000000f1', (select id from m3_customers where account = 'P-1'));
select pg_temp.assert((select bool_and(not unknown_sender) from proof_queue where conversation_id = '00000000-0000-0000-0000-0000000000f3'), 'linking clears the unknown-sender flag');

-- 4. claim lock ---------------------------------------------------------------------------
select claim_proof((select id from proofs where media_id = '00000000-0000-0000-0000-0000000000a5'));
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select pg_temp.assert(pg_temp.fails('select claim_proof((select id from proofs where media_id = ''00000000-0000-0000-0000-0000000000a5''))'), 'second agent cannot take a fresh claim');
select pg_temp.assert(pg_temp.fails('select verify_proof((select id from proofs where media_id = ''00000000-0000-0000-0000-0000000000a5''), ''[]'')'), 'unclaimed agent cannot verify');
reset role;
update proofs set claimed_at = now() - interval '1 hour' where media_id = '00000000-0000-0000-0000-0000000000a5';
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b2');
select claim_proof((select id from proofs where media_id = '00000000-0000-0000-0000-0000000000a5'));
select pg_temp.assert((select claimed_by from proofs where media_id = '00000000-0000-0000-0000-0000000000a5') = '00000000-0000-0000-0000-0000000000b2', 'stale claim can be taken over');
reset role;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.assert(pg_temp.fails('select save_proof_fields((select id from proofs where media_id = ''00000000-0000-0000-0000-0000000000a5''), 250, null, null)'), 'previous reviewer lost the claim');
select claim_proof((select id from proofs where media_id = '00000000-0000-0000-0000-0000000000a6')); -- reviewer of the duplicate (agent1 again)
reset role;
update proofs set claimed_by = '00000000-0000-0000-0000-0000000000b1', claimed_at = now() where media_id = '00000000-0000-0000-0000-0000000000a5';

-- 5. verify -----------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');

select pg_temp.assert(pg_temp.fails($q$select verify_proof((select p1 from _ids), jsonb_build_array(jsonb_build_object('invoice_id', (select i1 from _ids), 'amount', 100.5)))$q$), 'cannot verify without an amount');
select save_proof_fields((select p1 from _ids), 250, '2026-12-01', 'REF-1');
select pg_temp.assert(pg_temp.fails($q$select verify_proof((select p1 from _ids), '[]')$q$), 'cannot verify with no invoices');
select pg_temp.assert(pg_temp.fails($q$select verify_proof((select p1 from _ids), jsonb_build_array(jsonb_build_object('invoice_id', (select i1 from _ids), 'amount', 101)))$q$), 'cannot apply more than the invoice total');
select pg_temp.assert(pg_temp.fails($q$select verify_proof((select p1 from _ids), jsonb_build_array(jsonb_build_object('invoice_id', (select i1 from _ids), 'amount', 100.5), jsonb_build_object('invoice_id', (select i2 from _ids), 'amount', 200)))$q$), 'cannot apply more than the proof amount');
select pg_temp.assert(pg_temp.fails($q$select verify_proof((select p1 from _ids), jsonb_build_array(jsonb_build_object('invoice_id', (select i1 from _ids), 'amount', 100.5), jsonb_build_object('invoice_id', (select i2 from _ids), 'amount', 100)))$q$), 'a leftover needs a treatment');
select pg_temp.assert(pg_temp.fails($q$select verify_proof((select p1 from _ids), jsonb_build_array(jsonb_build_object('invoice_id', (select i1 from _ids), 'amount', 50), jsonb_build_object('invoice_id', (select i1 from _ids), 'amount', 50)), 'credit')$q$), 'same invoice twice is refused');
select pg_temp.assert((select status from proofs where id = (select p1 from _ids)) = 'in_review', 'failed verifies change nothing');

select verify_proof((select p1 from _ids),
  jsonb_build_array(jsonb_build_object('invoice_id', (select i1 from _ids), 'amount', 100.5), jsonb_build_object('invoice_id', (select i2 from _ids), 'amount', 100)),
  'credit');
select pg_temp.assert((select status from proofs where id = (select p1 from _ids)) = 'verified', 'proof verified');
select pg_temp.assert((select count(*) from proof_allocations where proof_id = (select p1 from _ids)) = 2, 'two allocations written');
select pg_temp.assert((select amount from proof_difference where proof_id = (select p1 from _ids)) = 49.5, 'difference recorded');
select pg_temp.assert((select status from m3_invoice_status where invoice_no = 'P-INV-1') = 'verified', 'fully paid invoice is verified');
select pg_temp.assert((select status from m3_invoice_status where invoice_no = 'P-INV-2') = 'matched', 'partly paid invoice is matched');
select pg_temp.assert(pg_temp.fails($q$select verify_proof((select p1 from _ids), '[]')$q$), 'a handled proof cannot be verified again');
select pg_temp.assert((select count(*) from proof_queue where status in ('new', 'in_review') and id = (select p1 from _ids)) = 0, 'verified proof leaves the open queue');

-- a second proof cannot over-pay what is already covered
select claim_proof((select p2 from _ids));
select save_proof_fields((select p2 from _ids), 500, null, null);
select pg_temp.assert(pg_temp.fails($q$select verify_proof((select p2 from _ids), jsonb_build_array(jsonb_build_object('invoice_id', (select i1 from _ids), 'amount', 10)), 'credit')$q$), 'paid invoice has nothing left to apply');
reset role;

select pg_temp.assert((select count(*) from audit_log where entity = 'proofs' and after ->> 'status' = 'verified') >= 1, 'verification is audited');
select pg_temp.assert((select count(*) from audit_log where entity = 'proof_allocations') >= 2, 'allocations are audited');

-- 6. reject -----------------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-0000-0000-0000000000b1');
select pg_temp.assert(pg_temp.fails($q$select reject_proof((select p2 from _ids), '  ')$q$), 'reject needs a reason');
select pg_temp.assert(pg_temp.fails($q$select reject_proof((select p2 from _ids), 'Slip unreadable', '00000000-0000-0000-0000-0000000000f9')$q$), 'reply must belong to the same conversation');
select reject_proof((select p2 from _ids), 'Duplicate slip');
select pg_temp.assert((select status from proofs where id = (select p2 from _ids)) = 'rejected', 'proof rejected');
select pg_temp.assert((select reject_reason from proofs where id = (select p2 from _ids)) = 'Duplicate slip', 'reason saved');
select pg_temp.assert(pg_temp.fails($q$select claim_proof((select p2 from _ids))$q$), 'rejected proof cannot be claimed');
reset role;

do $$ begin raise notice 'Proof tests passed'; end $$;
rollback;
