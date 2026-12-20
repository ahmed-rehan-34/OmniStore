-- OmniStore metadata schema. Run in the Supabase SQL Editor.

create table if not exists public.vaults (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  kdf_salt text not null,
  wrapped_vault_key text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.files (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  encrypted_name text not null,
  size_bytes bigint not null
    check (size_bytes > 0 and size_bytes <= 104857600),
  provider text not null check (provider in ('minio','b2','r2')),
  object_key text not null unique,
  status text not null default 'pending'
    check (status in ('pending','available','expired','deleting','delete_failed')),
  retention_days int not null check (retention_days > 0),
  expected_reads int not null default 0 check (expected_reads >= 0),
  estimated_cost numeric,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.file_keys (
  file_id uuid primary key references public.files(id) on delete cascade,
  wrapped_key text not null,
  iv text not null,
  created_at timestamptz not null default now()
);

create index if not exists files_owner_idx on public.files(owner_id);
create index if not exists files_status_idx on public.files(status);
create index if not exists files_expiry_idx
  on public.files(expires_at) where status = 'available';

-- updated_at: set on every status change so stuck 'deleting' rows can be detected.
alter table public.files
  add column if not exists updated_at timestamptz not null default now();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists files_set_updated_at on public.files;
create trigger files_set_updated_at
  before update on public.files
  for each row execute function public.set_updated_at();

-- Lets lifecycle find stale 'deleting' rows cheaply.
create index if not exists files_deleting_updated_idx
  on public.files(updated_at) where status = 'deleting';
create index if not exists files_pending_created_idx
  on public.files(created_at) where status = 'pending';

-- Row-level security
alter table public.vaults enable row level security;
alter table public.files enable row level security;
alter table public.file_keys enable row level security;

drop policy if exists "own vault" on public.vaults;
create policy "own vault" on public.vaults
  for all using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists "own files" on public.files;
create policy "own files" on public.files
  for select using (owner_id = auth.uid());

drop policy if exists "own file keys" on public.file_keys;
create policy "own file keys" on public.file_keys
  for select using (
    exists (
      select 1 from public.files f
      where f.id = file_id and f.owner_id = auth.uid()
    )
  );

-- Writes to files and file_keys go through the backend using the secret
-- (service role) key, which bypasses RLS. The backend must verify the user's
-- token and ownership in code.
