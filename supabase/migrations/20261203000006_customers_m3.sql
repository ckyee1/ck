-- Phase 5: customers and M3 invoices.
-- M3 adapter v1 = CSV import by an admin (import_m3). API/DB access can replace the caller later; tables stay the same.

-- Matching key: normalized phone digits. shortcut: Malaysian numbers only (leading 0 -> 60); revisit if other countries appear.
alter table m3_customers add column phone_digits text generated always as (
  case when regexp_replace(coalesce(phone, ''), '\D', '', 'g') ~ '^0'
       then '6' || regexp_replace(coalesce(phone, ''), '\D', '', 'g')
       else regexp_replace(coalesce(phone, ''), '\D', '', 'g') end
) stored;
create index on m3_customers (phone_digits);
create index on m3_customers using gin (name extensions.gin_trgm_ops);

-- Invoice status is derived, never stored.
--   verified = verified proofs cover the whole total
--   matched  = some proof allocation exists (pending review, or only partly covered)
--   unpaid   = nothing allocated
create view m3_invoice_status with (security_invoker = on) as
select
  i.id, i.customer_id, i.invoice_no, i.due_date, i.total, i.synced_at,
  coalesce(sum(a.amount) filter (where p.status = 'verified'), 0) as verified_amount,
  case
    when coalesce(sum(a.amount) filter (where p.status = 'verified'), 0) >= i.total then 'verified'
    when coalesce(sum(a.amount) filter (where p.status in ('new', 'in_review', 'verified')), 0) > 0 then 'matched'
    else 'unpaid'
  end as status
from m3_invoices i
left join proof_allocations a on a.invoice_id = i.id
left join proofs p on p.id = a.proof_id
group by i.id;

revoke all on m3_invoice_status from anon;
grant select on m3_invoice_status to authenticated;

-- Admin CSV import. Upserts only: customers/invoices missing from the file are left alone.
-- A bad file records a failed run and changes nothing else; the result says what happened.
create function import_m3(p_customers jsonb default '[]', p_invoices jsonb default '[]') returns jsonb
language plpgsql security definer set search_path = public as $$
declare run uuid; n_c int := 0; n_i int := 0;
begin
  if not is_admin() then raise exception 'only an admin can import'; end if;
  insert into m3_sync_runs (status) values ('running') returning id into run;
  begin
    if exists (select 1 from jsonb_to_recordset(p_customers) as x(account text, name text)
               where coalesce(trim(x.account), '') = '' or coalesce(trim(x.name), '') = '') then
      raise exception 'a customer row is missing account or name';
    end if;
    if exists (select 1 from jsonb_to_recordset(p_invoices) as x(invoice_no text, account text, total numeric)
               where coalesce(trim(x.invoice_no), '') = '' or coalesce(trim(x.account), '') = ''
                  or x.total is null or x.total < 0) then
      raise exception 'an invoice row is missing invoice_no or account, or has a bad total';
    end if;

    insert into m3_customers (account, name, phone, synced_at)
    select trim(x.account), trim(x.name), nullif(trim(x.phone), ''), now()
    from jsonb_to_recordset(p_customers) as x(account text, name text, phone text)
    on conflict (account) do update set name = excluded.name, phone = excluded.phone, synced_at = now();
    get diagnostics n_c = row_count;

    insert into m3_invoices (customer_id, invoice_no, due_date, total, synced_at)
    select c.id, trim(x.invoice_no), x.due_date, x.total, now()
    from jsonb_to_recordset(p_invoices) as x(invoice_no text, account text, due_date date, total numeric)
    join m3_customers c on c.account = trim(x.account)
    on conflict (invoice_no) do update
      set customer_id = excluded.customer_id, due_date = excluded.due_date, total = excluded.total, synced_at = now();
    get diagnostics n_i = row_count;

    update m3_sync_runs set status = 'ok', finished_at = now(), row_count = n_c + n_i where id = run;
    return jsonb_build_object('ok', true, 'customers', n_c, 'invoices', n_i,
                              'skipped', jsonb_array_length(p_invoices) - n_i);
  exception when others then
    update m3_sync_runs set status = 'failed', finished_at = now(), error = sqlerrm where id = run;
    return jsonb_build_object('ok', false, 'error', sqlerrm);
  end;
end $$;

-- Link a WhatsApp contact to an M3 customer. History is kept: the old link gets unlinked_at, a new row is added.
-- Replaces the direct insert/update policies so links cannot be edited in place.
drop policy "staff link" on contact_customer_links;
drop policy "staff unlink" on contact_customer_links;

create function link_contact(p_contact uuid, p_customer uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then raise exception 'not allowed'; end if;
  if exists (select 1 from contact_customer_links
             where contact_id = p_contact and customer_id = p_customer and unlinked_at is null) then
    return;
  end if;
  update contact_customer_links set unlinked_at = now() where contact_id = p_contact and unlinked_at is null;
  insert into contact_customer_links (contact_id, customer_id, linked_by) values (p_contact, p_customer, auth.uid());
end $$;

-- Customer search for the Customers page and Link to account.
-- p_phone = contact's normalized digits (exact match first); p_q = free text over name/account/phone.
create function find_customers(p_q text default null, p_phone text default '')
returns table (id uuid, account text, name text, phone text, phone_match boolean, unpaid bigint)
language sql stable security invoker set search_path = public, extensions as $$
  select c.id, c.account, c.name, c.phone,
         (p_phone <> '' and c.phone_digits = p_phone) as phone_match,
         (select count(*) from m3_invoice_status s where s.customer_id = c.id and s.status = 'unpaid') as unpaid
  from m3_customers c
  where (p_phone <> '' and c.phone_digits = p_phone)
     or (coalesce(p_q, '') <> '' and (c.name ilike '%' || p_q || '%' or c.account ilike '%' || p_q || '%' or c.phone ilike '%' || p_q || '%'))
     or (coalesce(p_q, '') = '' and p_phone = '')
  order by 5 desc, c.name
  limit 50
$$;

revoke execute on function import_m3(jsonb, jsonb), link_contact(uuid, uuid), find_customers(text, text) from public, anon;
grant execute on function import_m3(jsonb, jsonb), link_contact(uuid, uuid), find_customers(text, text) to authenticated;
