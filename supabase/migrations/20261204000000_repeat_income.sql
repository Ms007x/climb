-- Repeating tasks, and monthly income for the money coach.

alter table tasks
  add column repeat text check (repeat in ('daily', 'weekdays', 'weekly', 'monthly')),
  add column spawned_from uuid references tasks on delete set null;
create index on tasks (spawned_from);

alter table profiles add column monthly_income numeric(12,2) check (monthly_income >= 0);

-- Ticking a repeating task creates the next one; unticking takes it back (if it isn't done yet).
-- Works the same from every device and screen because it lives in the database.
-- shortcut: steps are in UTC, so across a daylight-saving change the next one can shift by an hour; store the user's time zone if that matters.
create function private.next_repeat() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  step interval;
  nxt timestamptz;
begin
  if new.repeat is null or new.due_at is null then return new; end if;

  if old.done_at is null and new.done_at is not null then
    step := case new.repeat when 'monthly' then interval '1 month' when 'weekly' then interval '7 days' else interval '1 day' end;
    nxt := new.due_at + step;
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

create trigger repeat_task after update of done_at on tasks
  for each row execute function private.next_repeat();
