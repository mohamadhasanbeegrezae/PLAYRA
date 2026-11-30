create table if not exists public.playra_users (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  password_hash text not null,
  salt text not null,
  vip boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.playra_sessions (
  token_hash text primary key,
  user_id uuid not null references public.playra_users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

alter table public.playra_users enable row level security;
alter table public.playra_sessions enable row level security;
