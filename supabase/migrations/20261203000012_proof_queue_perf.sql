-- Phase 8 load check: with a year of proofs (~30k) the queue took ~430 ms because the duplicate test (hash OR amount+reference)
-- could not use an index and scanned every proof for every open row. Split into two indexable lookups.
create index proofs_reference_idx on proofs (reference) where reference is not null;

create or replace view proof_queue with (security_invoker = on) as
select
  p.id, p.conversation_id, p.status, p.amount, p.paid_date, p.reference, p.ocr,
  p.created_at, p.claimed_by, p.claimed_at, cb.name as claimed_name, p.handled_at, p.reject_reason,
  ct.phone, ct.wa_name,
  l.customer_id, cu.account, cu.name as customer_name,
  md.mime, md.filename, md.storage_path,
  coalesce(
    -- same file (hash), earlier than this proof
    (select p2.id from media m2 join proofs p2 on p2.media_id = m2.id
      where md.sha256 is not null and m2.sha256 = md.sha256 and p2.id <> p.id
        and (p2.created_at, p2.id) < (p.created_at, p.id)
      order by p2.created_at, p2.id limit 1),
    -- same amount + reference + date, earlier than this proof
    (select p2.id from proofs p2
      where p.reference is not null and p.amount is not null and p2.reference = p.reference
        and p2.amount = p.amount and p2.paid_date is not distinct from p.paid_date and p2.id <> p.id
        and (p2.created_at, p2.id) < (p.created_at, p.id)
      order by p2.created_at, p2.id limit 1)
  ) as dup_of,
  (l.customer_id is null) as unknown_sender,
  (l.customer_id is not null and p.amount is not null and not exists (
     select 1 from m3_invoice_status s
     where s.customer_id = l.customer_id and s.status <> 'verified' and s.total = p.amount)) as differs
from proofs p
join conversations c on c.id = p.conversation_id
join contacts ct on ct.id = c.contact_id
join media md on md.id = p.media_id
left join profiles cb on cb.user_id = p.claimed_by
left join contact_customer_links l on l.contact_id = ct.id and l.unlinked_at is null
left join m3_customers cu on cu.id = l.customer_id;
