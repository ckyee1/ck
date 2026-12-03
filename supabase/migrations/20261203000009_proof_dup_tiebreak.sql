-- Duplicate detection: break created_at ties by id so two proofs from the same instant are not both "first".
create or replace view proof_queue with (security_invoker = on) as
select
  p.id, p.conversation_id, p.status, p.amount, p.paid_date, p.reference, p.ocr,
  p.created_at, p.claimed_by, p.claimed_at, cb.name as claimed_name, p.handled_at, p.reject_reason,
  ct.phone, ct.wa_name,
  l.customer_id, cu.account, cu.name as customer_name,
  md.mime, md.filename, md.storage_path,
  (select p2.id from proofs p2 join media m2 on m2.id = p2.media_id
    where p2.id <> p.id and (p2.created_at, p2.id) < (p.created_at, p.id)
      and ((md.sha256 is not null and m2.sha256 = md.sha256)
        or (p.reference is not null and p.amount is not null and p2.amount = p.amount
            and p2.reference = p.reference and p2.paid_date is not distinct from p.paid_date))
    order by p2.created_at, p2.id limit 1) as dup_of,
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
