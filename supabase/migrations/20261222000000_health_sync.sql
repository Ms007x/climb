-- Watch data from Apple Health, sent by an iPhone Shortcut. One row per local day.
create table public.health_days (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null check (day between '2000-01-01' and '2100-01-01'),
  steps int check (steps between 0 and 200000),
  sleep_min int check (sleep_min between 0 and 1440),
  resting_hr int check (resting_hr between 20 and 250),
  active_kcal int check (active_kcal between 0 and 20000),
  updated_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.health_days enable row level security;
create policy owner on public.health_days for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter publication supabase_realtime add table public.health_days;

-- The Shortcut signs in with a long random sync key; only its SHA-256 is stored, so the database can't leak it.
alter table public.profiles add column health_key_hash text unique check (health_key_hash ~ '^[0-9a-f]{64}$');
