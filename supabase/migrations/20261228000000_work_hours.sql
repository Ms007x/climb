-- Office hours (Mon-Fri): the trainer never orders study or reading while at work, and the study lock waits until after.
alter table public.profiles add column work_from time, add column work_to time;
-- The one account works 10 AM to 7 PM.
update public.profiles set work_from = '10:00', work_to = '19:00' where work_from is null;

-- Changing office hours is loosening (they pause the study lock), so it follows the morning-only rule too.
create or replace function private.rules_morning_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') = 'service_role' or session_user = 'postgres' or private.morning(old.time_zone) then return new; end if;
  if (old.bedtime is not null and new.bedtime is distinct from old.bedtime)
     or (old.study_from is not null and new.study_from is distinct from old.study_from)
     or (old.work_from is not null and (new.work_from, new.work_to) is distinct from (old.work_from, old.work_to))
     or (new.meal1_from, new.meal1_to, new.meal2_from, new.meal2_to) is distinct from (old.meal1_from, old.meal1_to, old.meal2_from, old.meal2_to)
     or (old.time_zone <> 'UTC' and new.time_zone is distinct from old.time_zone) then
    raise exception 'Rules can only be loosened between 5 AM and 12 PM. Excuses vaddu.' using errcode = 'P0001';
  end if;
  return new;
end $$;
