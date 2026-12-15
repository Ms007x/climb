-- The user's time zone, so "weekdays" repeats skip their Saturday and Sunday, not UTC's.
create function private.valid_tz(tz text) returns boolean
language plpgsql immutable set search_path = '' as $$
begin perform now() at time zone tz; return true; exception when others then return false; end $$;
grant usage on schema private to authenticated;
grant execute on function private.valid_tz(text) to authenticated;

alter table profiles add column time_zone text not null default 'UTC' check (char_length(time_zone) <= 64 and private.valid_tz(time_zone));

-- Upper limits for goals (a water goal of 200000 froze the Today screen).
alter table profiles add constraint profiles_goal_caps check (
  daily_goal_min <= 1440 and monthly_climb_m <= 50000 and kcal_goal <= 20000 and protein_goal <= 1000 and water_goal <= 40
  and saving_target < 1e9 and (monthly_income is null or monthly_income < 1e9)
) not valid;

create or replace function private.next_repeat() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  step interval;
  nxt timestamptz;
  n int;
  tz text;
begin
  if new.repeat is null or new.due_at is null or not isfinite(new.due_at) then return new; end if;

  if old.done_at is null and new.done_at is not null then
    select coalesce(p.time_zone, 'UTC') into tz from public.profiles p where p.id = new.user_id;
    tz := coalesce(tz, 'UTC');
    step := case new.repeat when 'monthly' then interval '1 month' when 'weekly' then interval '7 days' else interval '1 day' end;
    -- Undershoot (a month counted as 31 days), then the loop below runs only a few times.
    n := greatest(1, floor(extract(epoch from now() - new.due_at) / extract(epoch from case new.repeat when 'monthly' then interval '31 days' else step end))::int);
    nxt := new.due_at + step * n;
    -- Finishing late doesn't create a pile of overdue copies: jump to the first one still ahead.
    while nxt <= now() or (new.repeat = 'weekdays' and extract(isodow from nxt at time zone tz) > 5) loop
      n := n + 1;
      nxt := new.due_at + step * n; -- always from the original date, so the 31st stays the 31st
    end loop;
    insert into public.tasks (user_id, title, area, due_at, remind_at, repeat, spawned_from)
    values (new.user_id, new.title, new.area, nxt,
            case when new.remind_at is null then null else nxt - (new.due_at - new.remind_at) end,
            new.repeat, new.id);
  elsif old.done_at is not null and new.done_at is null then
    -- Take back the copy the tick made, unless the user has since edited it (then it's theirs to keep).
    delete from public.tasks where spawned_from = new.id and done_at is null
      and title = new.title and area is not distinct from new.area and repeat is not distinct from new.repeat;
  end if;
  return new;
end $$;
revoke all on function private.next_repeat() from public;
