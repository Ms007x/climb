-- Repeats keep their date. Replaces private.next_repeat(); no table changes.
-- Before: a monthly task on the 31st went 31 Jan, 28 Feb, then the 28th for good; months were added in UTC, so an early-morning
-- task on the 1st landed on the 29th; and unticking deleted the next copy even when its date had been changed by hand.

/* The next time a repeating task is due after `asof`, on the user's own clock. `dom`: the day of the month it really belongs to. */
create function private.next_due(due timestamptz, rep text, tz text, asof timestamptz, dom int) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare
  here timestamp := due at time zone tz;
  first date := date_trunc('month', here)::date;
  m date;
  nxt timestamptz;
  -- Start a step or so early (a month counted as 31 days), so the loop runs only a few times.
  n int := greatest(1, floor(extract(epoch from asof - due) / case rep when 'monthly' then 2678400 when 'weekly' then 604800 else 86400 end)::int - 1);
begin
  loop
    if rep = 'monthly' then
      m := (first + make_interval(months => n))::date;
      nxt := (m + (least(dom, extract(day from m + interval '1 month' - interval '1 day')::int) - 1) + here::time) at time zone tz;
    else
      nxt := (here + make_interval(days => n * case rep when 'weekly' then 7 else 1 end)) at time zone tz;
    end if;
    exit when nxt > asof and nxt > due and not (rep = 'weekdays' and extract(isodow from nxt at time zone tz) > 5);
    n := n + 1;
  end loop;
  return nxt;
end $$;
revoke all on function private.next_due(timestamptz, text, text, timestamptz, int) from public;

create or replace function private.next_repeat() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  tz text;
  dom int;
  nxt timestamptz;
  here timestamp;
  parent uuid := new.spawned_from;
  p record;
begin
  if new.repeat is null or new.due_at is null or not isfinite(new.due_at) then return new; end if;
  if (old.done_at is null) = (new.done_at is null) then return new; end if;

  select coalesce(x.time_zone, 'UTC') into tz from public.profiles x where x.id = new.user_id;
  tz := coalesce(tz, 'UTC');
  here := new.due_at at time zone tz;
  dom := extract(day from here);
  -- On the last day of a month it may be the 31st cut short: look back along the copies for the day it started from.
  if new.repeat = 'monthly' then
    while parent is not null and dom = extract(day from date_trunc('month', here) + interval '1 month' - interval '1 day') loop
      select t.due_at at time zone tz as here, t.spawned_from, t.repeat into p from public.tasks t where t.id = parent and t.user_id = new.user_id;
      exit when not found or p.here is null or p.repeat is distinct from 'monthly';
      dom := greatest(dom, extract(day from p.here)::int);
      here := p.here;
      parent := p.spawned_from;
    end loop;
  end if;

  if new.done_at is not null then
    -- Finishing late doesn't create a pile of overdue copies: jump to the first one after it was ticked.
    nxt := private.next_due(new.due_at, new.repeat, tz, new.done_at, dom);
    insert into public.tasks (user_id, title, area, due_at, remind_at, repeat, spawned_from)
    values (new.user_id, new.title, new.area, nxt,
            case when new.remind_at is null then null else nxt - (new.due_at - new.remind_at) end,
            new.repeat, new.id);
  else
    -- Take back the copy the tick made, unless the user has since edited it (then it's theirs to keep).
    delete from public.tasks where spawned_from = new.id and done_at is null
      and title = new.title and area is not distinct from new.area and repeat is not distinct from new.repeat
      and due_at = private.next_due(new.due_at, new.repeat, tz, old.done_at, dom);
  end if;
  return new;
end $$;
revoke all on function private.next_repeat() from public;
