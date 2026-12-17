-- AI answers kept so the same question is never paid for twice:
-- 'brief:YYYY-MM-DD' (daily brief), 'review:YYYY-MM-DD' (week starting that Monday), 'meal:<text>' (nutrition guess).
create table public.ai_notes (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  key text not null check (char_length(key) <= 220),
  body jsonb not null,
  at timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.ai_notes enable row level security;
create policy owner on public.ai_notes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Briefs and reviews are only read for their own day or week; meal guesses are kept for reuse.
select cron.schedule('climb-ai-notes-trim', '23 3 * * *',
  $$delete from public.ai_notes where key not like 'meal:%' and at < now() - interval '60 days'$$);
