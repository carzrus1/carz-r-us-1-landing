-- Back office Piece 2: Leads inbox workflow on the existing leads table.
-- Website forms keep inserting exactly as before (api/order.js); the
-- 30-minute email-alert check keys off lead id, which is unchanged.
-- Server-only access: RLS stays on with no public policies.

alter table public.leads
  add column if not exists read_at timestamptz,
  add column if not exists read_by uuid references public.admin_users(id) on delete set null,
  add column if not exists assigned_to uuid references public.admin_users(id) on delete set null,
  add column if not exists assigned_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

update public.leads set updated_at = created_at where updated_at is null;

-- Wider workflow, backward compatible: new/contacted/closed keep their
-- meaning; working/waiting slot in between.
alter table public.leads drop constraint if exists leads_status_check;
alter table public.leads add constraint leads_status_check
  check (status in ('new','working','contacted','waiting','closed'));

create index if not exists leads_created_idx on public.leads (created_at desc);
create index if not exists leads_read_idx on public.leads (read_at);
create index if not exists leads_status_idx on public.leads (status);
create index if not exists leads_assigned_idx on public.leads (assigned_to);
create index if not exists leads_source_idx on public.leads (source);

-- Internal staff notes on a lead (never shown to customers).
create table if not exists public.lead_notes (
  id bigint generated always as identity primary key,
  lead_id bigint not null references public.leads(id) on delete cascade,
  author_id uuid references public.admin_users(id) on delete set null,
  author_name text,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists lead_notes_lead_idx
  on public.lead_notes (lead_id, created_at);
alter table public.lead_notes enable row level security;

-- Grants: server (service_role) only. No anon/authenticated access.
revoke all on public.leads from anon, authenticated;
revoke all on public.lead_notes from anon, authenticated;
grant select, insert, update, delete on public.leads to service_role;
grant select, insert, update, delete on public.lead_notes to service_role;
grant usage, select on all sequences in schema public to service_role;
