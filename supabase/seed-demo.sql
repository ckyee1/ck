-- Demo data so Inbox and Search can be tried without WhatsApp/Meta. DEV ONLY, never run on production.
-- Safe to re-run. Remove later with the cleanup block at the bottom.
-- Files can't be demoed here (no real storage objects): image messages show as "[image]".
do $$
declare
  cu uuid; ct uuid; cv uuid;
  r record;
begin
  insert into m3_customers (account, name, phone) values ('TF-0412', 'Teratai Foods Sdn Bhd', '+60123456789')
  on conflict (account) do nothing;
  select id into cu from m3_customers where account = 'TF-0412';

  for r in select * from (values
    ('+60123456789', 'Teratai Foods',  now() - interval '30 minutes', true),
    ('+60100000001', 'Unknown sender', now() - interval '2 hours',    false),
    ('+60172210098', 'Maju Jaya',      now() - interval '5 hours',    false),
    ('+60115550123', 'Kedai Seng',     now() - interval '30 hours',   false)
  ) as t(phone, wa_name, last_in, link)
  loop
    insert into contacts (phone, wa_name) values (r.phone, r.wa_name) on conflict (phone) do nothing;
    select id into ct from contacts where phone = r.phone;
    insert into conversations (contact_id, last_inbound_at) values (ct, r.last_in)
    on conflict (contact_id) do update set last_inbound_at = excluded.last_inbound_at;
    select id into cv from conversations where contact_id = ct;

    insert into messages (conversation_id, direction, wa_message_id, type, body, status, created_at) values
      (cv, 'in',  'demo-' || r.phone || '-1', 'text',  'Selamat pagi, boleh check invoice saya?', 'received', r.last_in - interval '10 minutes'),
      (cv, 'out', 'demo-' || r.phone || '-2', 'text',  'Baik, kami semak sekarang.',              'read',     r.last_in - interval '5 minutes'),
      (cv, 'in',  'demo-' || r.phone || '-3', 'image', 'Ini slip bayaran',                         'received', r.last_in)
    on conflict (wa_message_id) do nothing;

    if r.link then
      insert into contact_customer_links (contact_id, customer_id)
      select ct, cu where not exists (select 1 from contact_customer_links where contact_id = ct and unlinked_at is null);
    end if;
  end loop;
end $$;

-- Sample approved templates for the picker. With real WhatsApp the names/bodies must match templates approved in Meta.
-- shortcut: bodies have no {{variables}}; add parameter support when real templates need them.
insert into wa_templates (name, language, body, approval_state) values
  ('proof_received',    'en', 'Hi, we received your payment slip and are checking it. We will update you soon.', 'approved'),
  ('payment_confirmed', 'en', 'Hi, your payment has been confirmed. Thank you.', 'approved'),
  ('proof_rejected',    'en', 'Hi, we could not match your payment slip. Please check the amount and send a new slip.', 'approved')
on conflict (name, language) do nothing;

-- Cleanup (run manually when done):
--   delete from wa_templates where name in ('proof_received','payment_confirmed','proof_rejected');
--   delete from messages where wa_message_id like 'demo-%';
--   delete from contact_customer_links where contact_id in (select id from contacts where phone in ('+60123456789','+60100000001','+60172210098','+60115550123'));
--   delete from conversations where contact_id in (select id from contacts where phone in ('+60123456789','+60100000001','+60172210098','+60115550123'));
--   delete from contacts where phone in ('+60123456789','+60100000001','+60172210098','+60115550123');
--   delete from m3_customers where account = 'TF-0412';
-- (audit_log rows stay by design.)
