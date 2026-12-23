-- One-time first-admin setup: a single-use, expiring setup token whose
-- SHA-256 hash is stored here. The setup endpoint only works while zero
-- staff accounts exist, so the first admin account can be claimed once,
-- by whoever holds the privately delivered setup link. The owner sets
-- his own password on that screen; it never passes through anyone else.
create table if not exists public.backoffice_setup (
  id int primary key check (id = 1),
  token_hash text not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.backoffice_setup enable row level security;
revoke all on public.backoffice_setup from anon, authenticated;
grant select, insert, update, delete on public.backoffice_setup to service_role;
