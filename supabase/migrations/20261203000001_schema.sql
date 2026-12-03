-- Phase 2: core schema. RLS lives in the next migration.
-- Deviation from plan §4: one table m3_customers instead of customers + m3_customers (they were duplicates).
-- Invoice status (unpaid/matched/verified) is derived by a view in Phase 5, not stored.

create extension if not exists pg_trgm;

create type app_role as enum ('agent', 'finance_lead', 'admin');
create type msg_dir as enum ('in', 'out');
create type msg_status as enum ('received', 'sending', 'sent', 'delivered', 'read', 'failed');
create type proof_status as enum ('new', 'in_review', 'verified', 'rejected');
create type diff_treatment as enum ('credit', 'apply', 'refund');
create type template_state as enum ('pending', 'approved', 'rejected', 'paused');

-- Staff ---------------------------------------------------------------
create table profiles (
  user_id uuid primary key references auth.users on delete cascade,
  name text not null default '',
  role app_role not null default 'agent',
  active boolean not null default false, -- new sign-ups stay inactive until an admin approves
  created_at timestamptz not null default now()
);

create table queues (
  id uuid primary key default gen_random_uuid(),
  name text not null unique
);

create table queue_members (
  queue_id uuid not null references queues on delete cascade,
  user_id uuid not null references profiles on delete cascade,
  primary key (queue_id, user_id)
);

-- M3 mirror -----------------------------------------------------------
create table m3_customers (
  id uuid primary key default gen_random_uuid(),
  account text not null unique,
  name text not null,
  phone text,
  synced_at timestamptz not null default now()
);

create table m3_invoices (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references m3_customers on delete cascade,
  invoice_no text not null unique,
  due_date date,
  total numeric(14,2) not null,
  synced_at timestamptz not null default now()
);
create index on m3_invoices (customer_id);

create table m3_sync_runs (
  id uuid primary key default gen_random_uuid(),
  status text not null check (status in ('running', 'ok', 'failed')),
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  row_count int,
  error text
);

-- WhatsApp ------------------------------------------------------------
create table contacts (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique, -- E.164
  wa_name text,
  created_at timestamptz not null default now()
);

-- History kept: relinking sets unlinked_at on the old row and inserts a new one.
create table contact_customer_links (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references contacts,
  customer_id uuid not null references m3_customers,
  linked_by uuid references profiles,
  linked_at timestamptz not null default now(),
  unlinked_at timestamptz
);
create unique index one_active_link_per_contact on contact_customer_links (contact_id) where unlinked_at is null;

create table conversations (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null unique references contacts,
  assignee uuid references profiles,
  queue_id uuid references queues,
  status text not null default 'open' check (status in ('open', 'closed')),
  last_inbound_at timestamptz, -- drives the 24 h reply window
  created_at timestamptz not null default now()
);
create index on conversations (assignee);
create index on conversations (queue_id);

create table messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations,
  direction msg_dir not null,
  wa_message_id text unique,
  type text not null default 'text',
  body text,
  status msg_status not null,
  error text,
  raw jsonb,
  sent_by uuid references profiles,
  created_at timestamptz not null default now()
);
create index on messages (conversation_id, created_at);

create table media (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references messages,
  storage_path text not null,
  mime text,
  size_bytes bigint,
  sha256 text, -- duplicate-proof detection
  created_at timestamptz not null default now()
);
create index on media (message_id);
create index on media (sha256);

create table wa_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  language text not null default 'en',
  body text not null,
  approval_state template_state not null default 'pending',
  synced_at timestamptz,
  unique (name, language)
);

-- Proofs --------------------------------------------------------------
create table proofs (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references conversations,
  media_id uuid not null unique references media,
  status proof_status not null default 'new',
  ocr jsonb,
  amount numeric(14,2),
  paid_date date,
  reference text,
  reject_reason text,
  reject_message_id uuid references messages,
  claimed_by uuid references profiles, -- soft lock while an agent reviews
  handled_by uuid references profiles,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index on proofs (status);

create table proof_allocations (
  id uuid primary key default gen_random_uuid(),
  proof_id uuid not null references proofs,
  invoice_id uuid not null references m3_invoices,
  amount numeric(14,2) not null check (amount > 0)
);
create index on proof_allocations (proof_id);
create index on proof_allocations (invoice_id);

create table proof_difference (
  proof_id uuid primary key references proofs,
  treatment diff_treatment not null,
  amount numeric(14,2) not null
);

-- Admin / compliance --------------------------------------------------
create table audit_log (
  id bigint generated always as identity primary key,
  actor uuid, -- no FK: history must survive user deletion
  action text not null,
  entity text not null,
  entity_id text,
  before jsonb,
  after jsonb,
  at timestamptz not null default now()
);
create index on audit_log (at desc);
create index on audit_log (actor);

create table settings (
  key text primary key,
  value jsonb,
  updated_by uuid references profiles,
  updated_at timestamptz not null default now()
);

create table purge_log (
  id uuid primary key default gen_random_uuid(),
  ran_at timestamptz not null default now(),
  messages_deleted int not null default 0,
  files_deleted int not null default 0,
  actor uuid
);

create table health_checks (
  name text primary key,
  status text not null check (status in ('ok', 'warn', 'down')),
  detail text,
  checked_at timestamptz not null default now()
);

create table migration_steps (
  n int primary key,
  title text not null,
  note text,
  state text not null default 'todo' check (state in ('done', 'warn', 'todo'))
);

-- New auth user -> inactive staff profile ------------------------------
create function handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into profiles (user_id, name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function handle_new_user();
