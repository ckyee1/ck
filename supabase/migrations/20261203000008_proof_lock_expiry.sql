-- A closed tab must not lock a proof forever: another agent may take over a claim older than 30 minutes.
alter table proofs add column claimed_at timestamptz;

create or replace function claim_proof(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r app_role; pr proofs; who text;
begin
  if not is_staff() then raise exception 'not allowed'; end if;
  select role into r from profiles where user_id = me;
  select * into pr from proofs where id = p_id for update;
  if not found then raise exception 'proof not found'; end if;
  if pr.status in ('verified', 'rejected') then raise exception 'proof already handled'; end if;
  if pr.claimed_by is not null and pr.claimed_by <> me and r = 'agent'
     and pr.claimed_at > now() - interval '30 minutes' then
    select name into who from profiles where user_id = pr.claimed_by;
    raise exception 'being reviewed by %', coalesce(who, 'someone else');
  end if;
  update proofs set claimed_by = me, claimed_at = now(), status = 'in_review' where id = p_id;
end $$;

-- verify/reject/save also accept a reviewer whose claim expired only if they re-claim first (they do on open).
-- The view exposes claimed_at so the UI can show "reviewing" only while the claim is fresh.
drop view proof_queue;
create view proof_queue with (security_invoker = on) as
select
  p.id, p.conversation_id, p.status, p.amount, p.paid_date, p.reference, p.ocr,
  p.created_at, p.claimed_by, p.claimed_at, cb.name as claimed_name, p.handled_at, p.reject_reason,
  ct.phone, ct.wa_name,
  l.customer_id, cu.account, cu.name as customer_name,
  md.mime, md.filename, md.storage_path,
  (select p2.id from proofs p2 join media m2 on m2.id = p2.media_id
    where p2.id <> p.id and p2.created_at < p.created_at
      and ((md.sha256 is not null and m2.sha256 = md.sha256)
        or (p.reference is not null and p.amount is not null and p2.amount = p.amount
            and p2.reference = p.reference and p2.paid_date is not distinct from p.paid_date))
    order by p2.created_at limit 1) as dup_of,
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

revoke all on proof_queue from anon;
grant select on proof_queue to authenticated;
