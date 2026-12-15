-- Hardening from the break test: bound what a signed-in user can store, and make repeats O(1).
-- Constraints are NOT VALID: they check every new write without failing on rows written before.

-- 1. Dates must be real dates (no 'infinity'), so no code ever loops or overflows on them.
alter table tasks add constraint tasks_dates_finite check (isfinite(due_at) and isfinite(remind_at) and isfinite(done_at)) not valid;
alter table blocks add constraint blocks_dates_finite check (isfinite(starts_at) and isfinite(ends_at) and ends_at - starts_at <= interval '7 days') not valid;
alter table expenses add constraint expenses_date_finite check (isfinite(spent_at)) not valid;
alter table meals add constraint meals_date_finite check (isfinite(eaten_at)) not valid;
alter table water add constraint water_date_finite check (isfinite(logged_at)) not valid;
alter table study_sessions add constraint study_date_finite check (isfinite(started_at)) not valid;
alter table savings_goals add constraint goals_date_finite check (isfinite(due_date)) not valid;

-- 2. Text lengths: no multi-megabyte titles.
alter table tasks add constraint tasks_text_len check (char_length(title) <= 500 and char_length(area) <= 60) not valid;
alter table blocks add constraint blocks_text_len check (char_length(title) <= 500) not valid;
alter table courses add constraint courses_text_len check (char_length(title) <= 500) not valid;
alter table lessons add constraint lessons_text_len check (char_length(title) <= 500) not valid;
alter table resources add constraint resources_text_len check (char_length(title) <= 500 and char_length(url) <= 2000 and (url is null or url ~* '^https?://')) not valid;
alter table expenses add constraint expenses_text_len check (char_length(what) <= 500 and char_length(category) <= 60) not valid;
alter table budgets add constraint budgets_text_len check (char_length(category) <= 60) not valid;
alter table savings_goals add constraint goals_text_len check (char_length(name) <= 200) not valid;
alter table meals add constraint meals_text_len check (char_length(note) <= 500) not valid;
alter table study_sessions add constraint study_text_len check (char_length(topic) <= 500) not valid;

-- 3. Money: NaN passes "> 0" in Postgres, so rule it out; also cap the food numbers.
alter table expenses add constraint expenses_not_nan check (amount <> 'NaN') not valid;
alter table budgets add constraint budgets_not_nan check (monthly <> 'NaN') not valid;
alter table savings_goals add constraint goals_not_nan check (target <> 'NaN') not valid;
alter table savings_deposits add constraint deposits_not_nan check (amount <> 'NaN') not valid;
alter table profiles add constraint profiles_not_nan check (saving_target <> 'NaN' and monthly_income <> 'NaN') not valid;
alter table meals add constraint meals_sane check (kcal <= 20000 and protein <= 2000) not valid;

-- 4. Push endpoints must be a real push service, or the server would POST anywhere the user says (SSRF).
alter table push_subscriptions add constraint push_endpoint_service check (
  char_length(endpoint) <= 1000 and char_length(p256dh) <= 200 and char_length(auth) <= 100 and
  endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/'
) not valid;

-- 5. A repeat copy may only point at the same user's task.
alter table tasks add constraint tasks_id_user unique (id, user_id);
alter table tasks drop constraint tasks_spawned_from_fkey;
alter table tasks add constraint tasks_spawned_same_user foreign key (spawned_from, user_id)
  references tasks (id, user_id) on delete set null (spawned_from) not valid;

-- 6. Next repeat: jump straight near today instead of stepping one day at a time from the due date.
create or replace function private.next_repeat() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  step interval;
  nxt timestamptz;
  n int;
begin
  if new.repeat is null or new.due_at is null or not isfinite(new.due_at) then return new; end if;

  if old.done_at is null and new.done_at is not null then
    step := case new.repeat when 'monthly' then interval '1 month' when 'weekly' then interval '7 days' else interval '1 day' end;
    -- Undershoot (a month counted as 31 days), then the loop below runs only a few times.
    n := greatest(1, floor(extract(epoch from now() - new.due_at) / extract(epoch from case new.repeat when 'monthly' then interval '31 days' else step end))::int);
    nxt := new.due_at + step * n;
    -- Finishing late doesn't create a pile of overdue copies: jump to the first one still ahead.
    while nxt <= now() or (new.repeat = 'weekdays' and extract(isodow from nxt) > 5) loop
      nxt := nxt + step;
    end loop;
    insert into public.tasks (user_id, title, area, due_at, remind_at, repeat, spawned_from)
    values (new.user_id, new.title, new.area, nxt,
            case when new.remind_at is null then null else nxt - (new.due_at - new.remind_at) end,
            new.repeat, new.id);
  elsif old.done_at is not null and new.done_at is null then
    delete from public.tasks where spawned_from = new.id and done_at is null;
  end if;
  return new;
end $$;
revoke all on function private.next_repeat() from public;
