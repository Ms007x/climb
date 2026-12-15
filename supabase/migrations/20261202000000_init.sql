-- Climb: one person's tasks, schedule, study, money and food. Every row belongs to auth.uid().

create table profiles (
  id uuid primary key references auth.users on delete cascade,
  daily_goal_min int not null default 60,
  monthly_climb_m int not null default 1800,
  kcal_goal int not null default 2200,
  protein_goal int not null default 90,
  water_goal int not null default 8,
  saving_target numeric(12,2) not null default 100,
  currency text not null default '$'
);

create table tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null,
  area text not null default 'Life',
  due_at timestamptz,
  remind_at timestamptz,
  reminded boolean not null default false,
  done_at timestamptz,
  created_at timestamptz not null default now()
);

create table blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  notify boolean not null default true,
  notified boolean not null default false,
  check (ends_at > starts_at)
);

create table courses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null,
  created_at timestamptz not null default now()
);

-- A course's path: lessons grouped into camps (1..n). The last camp is the summit.
create table lessons (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  course_id uuid not null references courses on delete cascade,
  camp int not null default 1 check (camp > 0),
  title text not null,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table resources (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  course_id uuid references courses on delete set null,
  camp int,
  title text not null,
  kind text not null default 'Article' check (kind in ('Video','Article','Notes','Code')),
  url text,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

create table study_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  course_id uuid references courses on delete set null,
  topic text not null default 'Study',
  minutes int not null check (minutes > 0 and minutes <= 720),
  started_at timestamptz not null default now()
);

create table expenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  what text not null,
  amount numeric(12,2) not null check (amount > 0),
  category text not null default 'Other',
  spent_at timestamptz not null default now()
);

create table budgets (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  category text not null,
  monthly numeric(12,2) not null check (monthly >= 0),
  primary key (user_id, category)
);

create table savings_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  target numeric(12,2) not null check (target > 0),
  due_date date,
  created_at timestamptz not null default now()
);

-- goal_id null = counts toward the monthly target only.
create table savings_deposits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  goal_id uuid references savings_goals on delete set null,
  amount numeric(12,2) not null check (amount <> 0),
  created_at timestamptz not null default now()
);

create table meals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  kind text not null check (kind in ('Breakfast','Lunch','Dinner','Snack')),
  healthy boolean not null default true,
  kcal int check (kcal >= 0),
  protein int check (protein >= 0),
  note text,
  eaten_at timestamptz not null default now()
);

create table water (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  glasses int not null default 1 check (glasses between -20 and 20),
  logged_at timestamptz not null default now()
);

create table push_subscriptions (
  endpoint text primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);

-- Owner-only access everywhere.
do $$
declare t text;
begin
  foreach t in array array['tasks','blocks','courses','lessons','resources','study_sessions','expenses','budgets','savings_goals','savings_deposits','meals','water','push_subscriptions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy owner on %I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('create index on %I (user_id)', t);
  end loop;
end $$;

alter table profiles enable row level security;
create policy owner on profiles for all using (id = auth.uid()) with check (id = auth.uid());

-- Every new account gets a profile with default goals.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id);
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Live sync between phone and laptop.
alter publication supabase_realtime add table
  profiles, tasks, blocks, courses, lessons, resources, study_sessions,
  expenses, budgets, savings_goals, savings_deposits, meals, water;

create index on tasks (remind_at) where not reminded and done_at is null;
create index on blocks (starts_at) where notify and not notified;
