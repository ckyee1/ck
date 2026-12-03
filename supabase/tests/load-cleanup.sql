-- Remove everything load-webhook.mjs created (fake customers +60199990000...). Run in the SQL editor as postgres.
-- Staging only. Messages are insert-only for clients, so this must run as the table owner.
begin;
create temp table _c as select id from contacts where phone like '+6019999%';
create temp table _v as select id from conversations where contact_id in (select id from _c);
create temp table _m as select id from messages where conversation_id in (select id from _v);

delete from proof_allocations where proof_id in (select id from proofs where conversation_id in (select id from _v));
delete from proof_difference where proof_id in (select id from proofs where conversation_id in (select id from _v));
delete from proofs where conversation_id in (select id from _v);
delete from media where message_id in (select id from _m);
delete from messages where id in (select id from _m);
delete from contact_customer_links where contact_id in (select id from _c);
delete from conversations where id in (select id from _v);
delete from contacts where id in (select id from _c);
delete from webhook_events where payload::text like '%wamid.LOAD%';
select (select count(*) from contacts where phone like '+6019999%') as contacts_left,
       (select count(*) from messages where body like 'load test %') as messages_left;
commit;
