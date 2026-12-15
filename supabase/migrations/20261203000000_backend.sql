-- Backend tune-up (docs/adr/0002-backend.md): faster security checks, date indexes,
-- links that can't cross accounts, goal checks, and reminders that run themselves.

-- 1. Security check once per query, not once per row.
do $$
declare t text;
begin
  foreach t in array array['tasks','blocks','courses','lessons','resources','study_sessions','expenses','budgets','savings_goals','savings_deposits','meals','water','push_subscriptions'] loop
    execute format('drop policy owner on %I', t);
    execute format('create policy owner on %I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
  end loop;
end $$;
drop policy owner on profiles;
create policy owner on profiles for all to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- 2. Screens read "since today / this week / this month": index by owner then date.
-- These replace the plain user_id index on the same tables (budgets' primary key already starts with user_id).
create index blocks_user_start_idx on blocks (user_id, starts_at);
create index sessions_user_start_idx on study_sessions (user_id, started_at);
create index expenses_user_spent_idx on expenses (user_id, spent_at);
create index meals_user_eaten_idx on meals (user_id, eaten_at);
create index water_user_logged_idx on water (user_id, logged_at);
drop index blocks_user_id_idx, study_sessions_user_id_idx, expenses_user_id_idx, meals_user_id_idx, water_user_id_idx, budgets_user_id_idx;

-- 3. A row can only point at a course or goal owned by the same account.
alter table courses add unique (id, user_id);
alter table savings_goals add unique (id, user_id);

alter table lessons drop constraint lessons_course_id_fkey,
  add foreign key (course_id, user_id) references courses (id, user_id) on delete cascade;
alter table resources drop constraint resources_course_id_fkey,
  add foreign key (course_id, user_id) references courses (id, user_id) on delete set null (course_id);
alter table study_sessions drop constraint study_sessions_course_id_fkey,
  add foreign key (course_id, user_id) references courses (id, user_id) on delete set null (course_id);
alter table savings_deposits drop constraint savings_deposits_goal_id_fkey,
  add foreign key (goal_id, user_id) references savings_goals (id, user_id) on delete set null (goal_id);
create index on lessons (course_id, user_id);
create index on resources (course_id, user_id);
create index on study_sessions (course_id, user_id);
create index on savings_deposits (goal_id, user_id);

-- 4. Goals divide charts, so they're whole numbers of at least 1.
alter table profiles
  add check (daily_goal_min >= 1 and monthly_climb_m >= 1 and kcal_goal >= 1 and protein_goal >= 1 and water_goal >= 1),
  add check (saving_target >= 0),
  add check (char_length(currency) between 1 and 3);

-- 5. Reminders: every minute the database calls the app's tick route.
-- The address and secret live in Vault, so nothing secret is in this file or in the job:
--   select vault.create_secret('https://YOUR-APP/api/push/tick', 'climb_tick_url');
--   select vault.create_secret('YOUR_CRON_SECRET', 'climb_cron_secret');
-- Until both exist the job does nothing.
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create schema if not exists private; -- not exposed through the API

create function private.climb_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare url text; secret text;
begin
  select decrypted_secret into url from vault.decrypted_secrets where name = 'climb_tick_url';
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'climb_cron_secret';
  if url is null or secret is null then return; end if;
  perform net.http_post(
    url := url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  );
end $$;
revoke all on function private.climb_tick() from public;

select cron.schedule('climb-tick', '* * * * *', 'select private.climb_tick()');
-- Keep the job history small: it gains a row every minute.
select cron.schedule('climb-cron-cleanup', '17 3 * * *', $$delete from cron.job_run_details where end_time < now() - interval '2 days'$$);
