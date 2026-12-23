-- Automation batch 1 (2026-12-23): no-match parts demand log, stale-car
-- age tracking, hot-lead flagging. AI description writer needs no schema.
-- Server-only access: RLS on, no public policies, service_role grants.

-- ---- Parts demand: searches that found nothing in the yard.
-- No customer PII: no IP, no name, no contact info — just the words
-- searched, so the counter can see what people want that we don't stock.
create table if not exists public.parts_demand_log (
  id bigint generated always as identity primary key,
  query text not null,
  year int,
  terms text,
  result_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists parts_demand_created_idx
  on public.parts_demand_log (created_at desc);
create index if not exists parts_demand_query_idx
  on public.parts_demand_log (query);
alter table public.parts_demand_log enable row level security;

-- ---- Stale cars: when a car first appeared in our system. Preserved
-- across daily syncs (the sync upsert never sends this column, so
-- merge-duplicates leaves it alone). Backfilled from created_at:
-- existing synced cars count from the first sync (2026-12-22), which
-- understates true time on the lot — ages get more accurate over time.
alter table public.vehicles
  add column if not exists first_seen_at timestamptz not null default now();
update public.vehicles
  set first_seen_at = created_at
  where first_seen_at > created_at;
create index if not exists vehicles_first_seen_idx
  on public.vehicles (first_seen_at);

-- ---- Hot leads: score computed at insert (api/order.js) and backfilled
-- on read for older rows (api/admin/leads.js). Null score = not scored yet.
-- The 30-minute email-alert check reads the leads table by id and is
-- unaffected; it can mention is_hot/hot_score when it picks up a lead.
alter table public.leads
  add column if not exists hot_score int,
  add column if not exists is_hot boolean not null default false,
  add column if not exists hot_reasons text[] not null default '{}';
create index if not exists leads_hot_idx on public.leads (is_hot);

-- ---- Grants: server (service_role) only.
revoke all on public.parts_demand_log from anon, authenticated;
grant select, insert, update, delete on public.parts_demand_log to service_role;
grant usage, select on all sequences in schema public to service_role;
