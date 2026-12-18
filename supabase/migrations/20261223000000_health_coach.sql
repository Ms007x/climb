-- Health coach: meal slots, food list, the morning plan, photo meals, macro goals, nudges.

alter table public.profiles
  add column sex text check (sex in ('male', 'female')),
  add column meal1_from time not null default '13:00',
  add column meal1_to time not null default '14:00',
  add column meal2_from time not null default '20:30',
  add column meal2_to time not null default '21:00',
  add column manual_goals boolean not null default false,
  add column carbs_goal int check (carbs_goal between 0 and 2000),
  add column fat_goal int check (fat_goal between 0 and 1000),
  add column step_goal int check (step_goal between 0 and 100000),
  add column sleep_goal_min int not null default 450 check (sleep_goal_min between 0 and 1440),
  add constraint meal_slots_in_order check (meal1_from < meal1_to and meal1_to <= meal2_from and meal2_from < meal2_to);

-- Foods he actually eats, per 100 g; piece_g lets "3 roti" count.
create table public.foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(trim(name)) between 1 and 60),
  kcal_100 numeric(6,1) not null check (kcal_100 between 0 and 900),
  protein_100 numeric(5,1) not null default 0 check (protein_100 between 0 and 100),
  carbs_100 numeric(5,1) not null default 0 check (carbs_100 between 0 and 100),
  fat_100 numeric(5,1) not null default 0 check (fat_100 between 0 and 100),
  piece_g numeric(6,1) check (piece_g > 0 and piece_g <= 5000),
  created_at timestamptz not null default now()
);
create unique index foods_user_name_idx on public.foods (user_id, lower(name));

-- The day's plan, one row per meal: [{food_id, name, grams}].
create table public.day_plans (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  day date not null check (day between '2000-01-01' and '2100-01-01'),
  meal smallint not null check (meal in (1, 2)),
  items jsonb not null default '[]' check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 20),
  updated_at timestamptz not null default now(),
  primary key (user_id, day, meal)
);

alter table public.foods enable row level security;
create policy owner on public.foods for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter table public.day_plans enable row level security;
create policy owner on public.day_plans for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
alter publication supabase_realtime add table public.foods, public.day_plans;

-- A meal's plan is fixed once its slot opens (and past days are fixed), whoever the client is.
create function private.plan_frozen() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; p record; local timestamp;
begin
  r := case when tg_op = 'DELETE' then old else new end;
  select coalesce(time_zone, 'UTC') as tz, meal1_from, meal2_from into p from public.profiles where id = r.user_id;
  local := now() at time zone coalesce(p.tz, 'UTC');
  if r.day < local::date
     or (r.day = local::date and local::time >= case when r.meal = 1 then p.meal1_from else p.meal2_from end) then
    raise exception 'This meal is fixed now' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger plan_frozen before insert or update or delete on public.day_plans for each row execute function private.plan_frozen();

-- Photo meals: slot, photo, the AI-checked status, the items eaten and the extra macros.
alter table public.meals
  add column slot smallint check (slot in (1, 2)),
  add column photo text check (char_length(photo) <= 200000 and photo like 'data:image/%'),
  add column status text check (status in ('on_plan', 'off_plan', 'skipped', 'missed', 'extra')),
  add column items jsonb check (items is null or (jsonb_typeof(items) = 'array' and jsonb_array_length(items) <= 30)),
  add column carbs int check (carbs >= 0),
  add column fat int check (fat >= 0);

-- Only the server (after the photo check) may write slot meals or their verdicts; the app may write extras.
create function private.slot_meals_server_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- session_user is 'authenticator' for every API call; 'postgres' only for direct maintenance SQL.
  if coalesce(auth.role(), '') <> 'service_role' and session_user <> 'postgres'
     and ((tg_op <> 'DELETE' and (new.slot is not null or new.status in ('on_plan', 'off_plan', 'skipped', 'missed')))
          or (tg_op <> 'INSERT' and (old.slot is not null or old.status in ('on_plan', 'off_plan', 'skipped', 'missed')))) then
    raise exception 'Meal slots are logged through the photo check' using errcode = 'P0001';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger slot_meals_server_only before insert or update or delete on public.meals for each row execute function private.slot_meals_server_only();

-- Photo check results are the server's alone: the app can't plant a "match" before confirming.
create policy no_photo_notes on public.ai_notes as restrictive for all to authenticated
  using (key not like 'photo:%') with check (key not like 'photo:%');

alter table public.health_days
  add column workout_min int check (workout_min between 0 and 1440),
  add column distance_m int check (distance_m between 0 and 200000);

-- Each nudge goes once a day; server only.
create table public.nudges_sent (
  user_id uuid not null references auth.users on delete cascade,
  day date not null,
  kind text not null check (char_length(kind) <= 20),
  primary key (user_id, day, kind)
);
alter table public.nudges_sent enable row level security;
select cron.schedule('climb-nudges-trim', '29 3 * * *', $$delete from public.nudges_sent where day < current_date - 14$$);
