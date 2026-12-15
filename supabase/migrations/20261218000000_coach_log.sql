-- Coach log: for each question, which AI providers were tried, which failed and why, and which answered.
create table coach_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  at timestamptz not null default now(),
  answered_by text check (char_length(answered_by) <= 40),
  attempts jsonb not null default '[]' check (jsonb_typeof(attempts) = 'array' and pg_column_size(attempts) < 20000)
);
alter table coach_runs enable row level security;
create policy owner on coach_runs for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create index on coach_runs (user_id, at desc);

-- Keep 90 days of log.
select cron.schedule('climb-coach-log-trim', '17 3 * * *', $$delete from public.coach_runs where at < now() - interval '90 days'$$);
