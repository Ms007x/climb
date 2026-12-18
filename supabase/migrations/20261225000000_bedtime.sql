-- Bedtime: apps lock for 7 hours from this local time (null = off). See lib/schedule sleepLock.
alter table public.profiles add column bedtime time;
