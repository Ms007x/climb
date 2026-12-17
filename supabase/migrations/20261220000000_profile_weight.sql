-- Personal details and a weight goal. All optional.
alter table public.profiles
  add column full_name text check (char_length(full_name) <= 80),
  add column dob date check (dob between '1900-01-01' and '2100-01-01'),
  add column height_cm numeric(4,1) check (height_cm between 50 and 272),
  add column goal_weight_kg numeric(4,1) check (goal_weight_kg between 20 and 400),
  -- A small photo resized on the device (about 10 KB), kept as a data URL so it syncs with the profile.
  add column avatar text check (char_length(avatar) <= 200000 and avatar like 'data:image/%');

-- Weigh-ins over time; the latest one is the current weight.
create table public.weights (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kg numeric(4,1) not null check (kg between 20 and 400),
  at timestamptz not null default now() check (isfinite(at))
);
alter table public.weights enable row level security;
create policy owner on public.weights for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create index weights_user_at_idx on public.weights (user_id, at);
alter publication supabase_realtime add table public.weights;
