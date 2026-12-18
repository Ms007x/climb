-- Strict rules: from the app, a lock can be switched on any time, but loosened (changed, cleared, a daily course
-- lowered or deleted) only between 05:00 and 12:00 local time, so it can't be dodged at the moment it bites.
-- The server (service_role) and direct maintenance (postgres) are not limited.
create function private.morning(tz text) returns boolean
language sql stable set search_path = '' as $$
  select (now() at time zone coalesce(nullif(tz, ''), 'UTC'))::time between '05:00' and '12:00'
$$;

create function private.rules_morning_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') = 'service_role' or session_user = 'postgres' or private.morning(old.time_zone) then return new; end if;
  if (old.bedtime is not null and new.bedtime is distinct from old.bedtime)
     or (old.study_from is not null and new.study_from is distinct from old.study_from)
     or (new.meal1_from, new.meal1_to, new.meal2_from, new.meal2_to) is distinct from (old.meal1_from, old.meal1_to, old.meal2_from, old.meal2_to)
     or (old.time_zone <> 'UTC' and new.time_zone is distinct from old.time_zone) then
    raise exception 'Rules can only be loosened between 5 AM and 12 PM. Excuses vaddu.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger rules_morning_only before update on public.profiles for each row execute function private.rules_morning_only();

create function private.courses_morning_only() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tz text;
begin
  if coalesce(auth.role(), '') = 'service_role' or session_user = 'postgres' or coalesce(old.per_day, 0) = 0 then return coalesce(new, old); end if;
  if tg_op = 'UPDATE' and new.per_day >= old.per_day then return new; end if;
  select time_zone into tz from public.profiles where id = old.user_id;
  if private.morning(tz) then return coalesce(new, old); end if;
  raise exception 'A daily course can only be lowered or deleted between 5 AM and 12 PM. Excuses vaddu.' using errcode = 'P0001';
end $$;
create trigger courses_morning_only before update or delete on public.courses for each row execute function private.courses_morning_only();

revoke execute on function private.morning(text), private.rules_morning_only(), private.courses_morning_only() from public, anon, authenticated;
