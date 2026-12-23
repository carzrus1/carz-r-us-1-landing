-- Back office Piece 1: staff auth + full Cars management.
-- Server-only access: RLS stays on with no public policies on tables.
-- The admin API (Vercel serverless) uses the Supabase secret key and
-- enforces roles (admin/editor/sales) on every request.

-- ---- Staff accounts (custom auth; passwords stored only as scrypt hashes)
create table if not exists public.admin_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email)),
  display_name text,
  password_hash text not null,
  role text not null check (role in ('admin','editor','sales')),
  is_active boolean not null default true,
  must_change_password boolean not null default false,
  failed_login_count int not null default 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  created_by uuid references public.admin_users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.admin_users enable row level security;

-- ---- Vehicles: remaining Vehica fields + back-office management flags
alter table public.vehicles
  add column if not exists price_type text,
  add column if not exists condition text,
  add column if not exists cylinders text,
  add column if not exists horsepower int,
  add column if not exists interior_color text,
  add column if not exists doors int,
  add column if not exists seats int,
  add column if not exists featured boolean not null default false,
  add column if not exists features text[] not null default '{}',
  add column if not exists safety_features text[] not null default '{}',
  add column if not exists managed_in_backoffice boolean not null default false,
  add column if not exists deleted_at timestamptz,
  add column if not exists prev_status text;

-- Allow draft status (trashed = deleted_at is not null, status preserved
-- in prev_status so restore returns the car to where it was).
alter table public.vehicles drop constraint if exists vehicles_status_check;
alter table public.vehicles add constraint vehicles_status_check
  check (status in ('available','sold','layaway','pending','draft'));

create index if not exists vehicles_status_location_idx
  on public.vehicles (status, location);
create index if not exists vehicles_managed_idx
  on public.vehicles (managed_in_backoffice);

-- ---- Grants: server (service_role) only. No anon/authenticated access.
revoke all on public.admin_users from anon, authenticated;
grant select, insert, update, delete on public.admin_users to service_role;
grant select, insert, update, delete on public.vehicles to service_role;
grant usage, select on all sequences in schema public to service_role;

-- ---- Photo storage: public-read bucket, writes only via admin API
-- (server-side secret key). 5 MB per file, images only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vehicle-photos', 'vehicle-photos', true, 5242880,
  array['image/jpeg','image/png','image/webp']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Public read of vehicle photos (bucket is public; policy covers API reads).
drop policy if exists "vehicle photos public read" on storage.objects;
create policy "vehicle photos public read"
  on storage.objects for select
  to public
  using (bucket_id = 'vehicle-photos');
-- No insert/update/delete policies: only the server secret key can write.
