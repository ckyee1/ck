-- Phase 6: payment proof matching.
-- Proofs are created by a trigger on media, changed only through RPCs (claim, save, verify, reject).

-- 1. Detection: every inbound image or PDF becomes a proof in the queue --------------------
create function create_proof_for_media() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.mime like 'image/%' or new.mime = 'application/pdf' then
    insert into proofs (conversation_id, media_id)
    select m.conversation_id, new.id from messages m where m.id = new.message_id
    on conflict (media_id) do nothing;
  end if;
  return new;
end $$;

create trigger media_creates_proof after insert on media
  for each row execute function create_proof_for_media();

-- Existing media (before this migration) joins the queue too.
insert into proofs (conversation_id, media_id)
select m.conversation_id, md.id
from media md join messages m on m.id = md.message_id
where md.mime like 'image/%' or md.mime = 'application/pdf'
on conflict (media_id) do nothing;

-- 2. Clients no longer write proofs directly ----------------------------------------------
drop policy "staff handle proofs" on proofs;
drop policy "staff allocate" on proof_allocations;
drop policy "staff difference" on proof_difference;
revoke insert, update, delete on proofs, proof_allocations, proof_difference from authenticated;

-- 3. Queue view: flags are computed, not stored ----------------------------------------------
create view proof_queue with (security_invoker = on) as
select
  p.id, p.conversation_id, p.status, p.amount, p.paid_date, p.reference, p.ocr,
  p.created_at, p.claimed_by, cb.name as claimed_name, p.handled_at, p.reject_reason,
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

-- 4. Working RPCs --------------------------------------------------------------------------
create function claim_proof(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r app_role; pr proofs; who text;
begin
  if not is_staff() then raise exception 'not allowed'; end if;
  select role into r from profiles where user_id = me;
  select * into pr from proofs where id = p_id for update;
  if not found then raise exception 'proof not found'; end if;
  if pr.status in ('verified', 'rejected') then raise exception 'proof already handled'; end if;
  if pr.claimed_by is not null and pr.claimed_by <> me and r = 'agent' then
    select name into who from profiles where user_id = pr.claimed_by;
    raise exception 'being reviewed by %', coalesce(who, 'someone else');
  end if;
  update proofs set claimed_by = me, status = 'in_review' where id = p_id;
end $$;

create function release_proof(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r app_role; pr proofs;
begin
  if not is_staff() then raise exception 'not allowed'; end if;
  select role into r from profiles where user_id = me;
  select * into pr from proofs where id = p_id for update;
  if not found then raise exception 'proof not found'; end if;
  if pr.status in ('verified', 'rejected') then return; end if;
  if pr.claimed_by is distinct from me and r = 'agent' then raise exception 'only the reviewer or a lead can release'; end if;
  update proofs set claimed_by = null, status = 'new' where id = p_id;
end $$;

-- Agent-edited OCR values. Only the reviewer (or a lead) may edit.
create function save_proof_fields(p_id uuid, p_amount numeric, p_date date, p_ref text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r app_role; pr proofs;
begin
  if not is_staff() then raise exception 'not allowed'; end if;
  select role into r from profiles where user_id = me;
  select * into pr from proofs where id = p_id for update;
  if not found then raise exception 'proof not found'; end if;
  if pr.status in ('verified', 'rejected') then raise exception 'proof already handled'; end if;
  if pr.claimed_by is distinct from me and r = 'agent' then raise exception 'claim the proof first'; end if;
  if p_amount is not null and p_amount <= 0 then raise exception 'amount must be positive'; end if;
  update proofs set amount = p_amount, paid_date = p_date, reference = nullif(trim(p_ref), '') where id = p_id;
end $$;

-- One transaction: allocations, difference, status, audit. Invoice status follows from the view.
-- p_allocs: [{"invoice_id": uuid, "amount": number}]
create function verify_proof(p_id uuid, p_allocs jsonb, p_treatment diff_treatment default null) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := auth.uid(); r app_role; pr proofs;
  a record; total_alloc numeric := 0; diff numeric; remaining numeric; custs int; dups int;
begin
  if not is_staff() then raise exception 'not allowed'; end if;
  select role into r from profiles where user_id = me;
  select * into pr from proofs where id = p_id for update;
  if not found then raise exception 'proof not found'; end if;
  if pr.status in ('verified', 'rejected') then raise exception 'proof already handled'; end if;
  if pr.claimed_by is distinct from me and r = 'agent' then raise exception 'claim the proof first'; end if;
  if pr.amount is null or pr.amount <= 0 then raise exception 'enter the proof amount first'; end if;
  if jsonb_typeof(p_allocs) <> 'array' or jsonb_array_length(p_allocs) = 0 then raise exception 'select at least one invoice'; end if;

  if exists (select 1 from jsonb_to_recordset(p_allocs) as x(invoice_id uuid, amount numeric)
             where x.invoice_id is null or x.amount is null or x.amount <= 0) then
    raise exception 'each allocation needs an invoice and a positive amount';
  end if;
  select sum(x.amount), count(*) - count(distinct x.invoice_id) into total_alloc, dups
    from jsonb_to_recordset(p_allocs) as x(invoice_id uuid, amount numeric);
  if dups > 0 then raise exception 'an invoice is listed twice'; end if;
  if exists (select 1 from jsonb_to_recordset(p_allocs) as x(invoice_id uuid, amount numeric)
             left join m3_invoices i on i.id = x.invoice_id where i.id is null) then
    raise exception 'unknown invoice';
  end if;
  select count(distinct i.customer_id) into custs
    from jsonb_to_recordset(p_allocs) as x(invoice_id uuid, amount numeric) join m3_invoices i on i.id = x.invoice_id;
  if custs <> 1 then raise exception 'all invoices must belong to one customer'; end if;

  for a in select x.invoice_id, x.amount, i.total, i.invoice_no
           from jsonb_to_recordset(p_allocs) as x(invoice_id uuid, amount numeric) join m3_invoices i on i.id = x.invoice_id loop
    select a.total - coalesce(sum(pa.amount), 0) into remaining
      from proof_allocations pa join proofs pp on pp.id = pa.proof_id
      where pa.invoice_id = a.invoice_id and pp.status = 'verified';
    if a.amount > remaining then raise exception 'allocation to % exceeds what is still unpaid', a.invoice_no; end if;
  end loop;

  if total_alloc > pr.amount then raise exception 'allocated more than the proof amount'; end if;
  diff := pr.amount - total_alloc;
  if diff > 0 and p_treatment is null then raise exception 'choose how to record the difference'; end if;

  insert into proof_allocations (proof_id, invoice_id, amount)
    select p_id, x.invoice_id, x.amount from jsonb_to_recordset(p_allocs) as x(invoice_id uuid, amount numeric);
  if diff > 0 then insert into proof_difference (proof_id, treatment, amount) values (p_id, p_treatment, diff); end if;
  update proofs set status = 'verified', handled_by = me, handled_at = now() where id = p_id;
end $$;

-- p_message: id of the template message already sent through wa-send (optional, e.g. "not a payment proof").
create function reject_proof(p_id uuid, p_reason text, p_message uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); r app_role; pr proofs;
begin
  if not is_staff() then raise exception 'not allowed'; end if;
  select role into r from profiles where user_id = me;
  select * into pr from proofs where id = p_id for update;
  if not found then raise exception 'proof not found'; end if;
  if pr.status in ('verified', 'rejected') then raise exception 'proof already handled'; end if;
  if pr.claimed_by is distinct from me and r = 'agent' then raise exception 'claim the proof first'; end if;
  if coalesce(trim(p_reason), '') = '' then raise exception 'reason is required'; end if;
  if p_message is not null and not exists (
    select 1 from messages where id = p_message and conversation_id = pr.conversation_id and direction = 'out'
  ) then raise exception 'message does not belong to this conversation'; end if;
  update proofs set status = 'rejected', reject_reason = trim(p_reason), reject_message_id = p_message,
    handled_by = me, handled_at = now() where id = p_id;
end $$;

-- Audit the money-relevant tables too.
create trigger audit_allocations after insert on proof_allocations
  for each row execute function audit_row('id');
create trigger audit_difference after insert on proof_difference
  for each row execute function audit_row('proof_id');

revoke execute on function claim_proof(uuid), release_proof(uuid), save_proof_fields(uuid, numeric, date, text),
  verify_proof(uuid, jsonb, diff_treatment), reject_proof(uuid, text, uuid), create_proof_for_media() from public, anon;
grant execute on function claim_proof(uuid), release_proof(uuid), save_proof_fields(uuid, numeric, date, text),
  verify_proof(uuid, jsonb, diff_treatment), reject_proof(uuid, text, uuid) to authenticated;
