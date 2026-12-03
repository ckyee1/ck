-- Read-side load check: ~30k messages, 20 repeated reads of each hot query as a signed-in agent (RLS applies).
-- Runs in one transaction and rolls back. Last SELECT shows average milliseconds per call.
begin;

create function pg_temp.as_user(uid uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

insert into auth.users (id, email, aud, role, instance_id)
values ('00000000-0000-0000-0000-0000000000e0', 'perf@test.local', 'authenticated', 'authenticated', '00000000-0000-0000-0000-000000000000');
update profiles set active = true where user_id = '00000000-0000-0000-0000-0000000000e0';

insert into contacts (id, phone) select gen_random_uuid(), '+6019888' || lpad(g::text, 4, '0') from generate_series(1, 200) g;
insert into conversations (contact_id, last_inbound_at) select id, now() from contacts where phone like '+6019888%';
insert into messages (conversation_id, direction, status, type, body, created_at)
select c.id, 'in', 'received', case when g % 15 = 0 then 'image' else 'text' end,
       (array['invoice','payment','transfer','slip','boleh check','terima kasih','resit','bayaran'])[1 + floor(random() * 8)::int] || ' ' || g,
       now() - (random() * interval '60 days')
from conversations c join contacts ct on ct.id = c.contact_id, generate_series(1, 150) g
where ct.phone like '+6019888%';
-- every image becomes a proof through the media trigger, as in production
insert into media (message_id, storage_path, mime, size_bytes, sha256)
select m.id, 'perf/' || m.id, 'image/jpeg', 100000, md5(m.id::text) from messages m where m.type = 'image' and m.body is not null
  and m.conversation_id in (select c.id from conversations c join contacts ct on ct.id = c.contact_id where ct.phone like '+6019888%');
-- a year of history: all proofs handled except 50 open, as in a healthy queue
update proofs set status = 'verified', amount = 100 + (random() * 5000)::int, reference = 'REF' || (random() * 100000)::int, paid_date = current_date - (random() * 300)::int;
update proofs set status = 'new', handled_at = null where id in (select id from proofs order by random() limit 50);
analyze messages; analyze media; analyze proofs; analyze conversations;

create temp table _t (name text, avg_ms numeric, rows_seen bigint);
grant all on _t to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-0000000000e0');

do $$
declare t timestamptz; n bigint; cid uuid; i int; reps constant int := 20;
begin
  select id into cid from conversations order by random() limit 1;

  t := clock_timestamp();
  for i in 1..reps loop select count(*) into n from inbox; end loop;
  insert into _t values ('inbox list', round(extract(epoch from clock_timestamp() - t) * 1000 / reps, 1), n);

  t := clock_timestamp();
  for i in 1..reps loop select count(*) into n from messages m left join media md on md.message_id = m.id where m.conversation_id = cid; end loop;
  insert into _t values ('open one thread (with media)', round(extract(epoch from clock_timestamp() - t) * 1000 / reps, 1), n);

  t := clock_timestamp();
  for i in 1..reps loop select count(*) into n from search_messages('+601988800', null, null, false); end loop;
  insert into _t values ('search by phone', round(extract(epoch from clock_timestamp() - t) * 1000 / reps, 1), n);

  t := clock_timestamp();
  for i in 1..reps loop select count(*) into n from search_messages('+601988800', current_date - 30, current_date, false); end loop;
  insert into _t values ('search by phone, last 30 days', round(extract(epoch from clock_timestamp() - t) * 1000 / reps, 1), n);

  t := clock_timestamp();
  for i in 1..reps loop select count(*) into n from proof_queue where status in ('new', 'in_review'); end loop;
  insert into _t values ('proof queue', round(extract(epoch from clock_timestamp() - t) * 1000 / reps, 1), n);
end $$;
reset role;

select * from _t;
rollback;
