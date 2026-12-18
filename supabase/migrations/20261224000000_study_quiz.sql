-- Study quiz: daily course portions, done only by passing a quiz; an evening study lock.

alter table public.courses add column per_day int not null default 0 check (per_day between 0 and 5);
alter table public.lessons add column notes text check (char_length(notes) <= 500);
alter table public.profiles add column study_from time;

-- Quizzes hold the answers, so the app can't read them: RLS on, no policies, server (service role) only.
create table public.study_quizzes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  course_id uuid not null references public.courses on delete cascade,
  day date not null,
  lesson_ids uuid[] not null,
  questions jsonb not null,
  answers jsonb,
  score int,
  passed boolean,
  created_at timestamptz not null default now()
);
alter table public.study_quizzes enable row level security;
create index on public.study_quizzes (user_id, day);

-- A daily course's lessons are finished by passing the quiz, not by a tap. Un-ticking stays allowed, and so does
-- marking done again a lesson a passed quiz already covered (Undo after a delete or an un-tick).
create or replace function private.daily_lessons_server_only() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' and session_user <> 'postgres'
     and new.done and not coalesce(case when tg_op = 'UPDATE' then old.done end, false)
     and exists (select 1 from public.courses c where c.id = new.course_id and c.per_day > 0)
     and not exists (select 1 from public.study_quizzes q where q.user_id = new.user_id and q.passed and new.id = any (q.lesson_ids)) then
    raise exception 'Pass the quiz to finish this lesson' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger daily_lessons_server_only before insert or update on public.lessons for each row execute function private.daily_lessons_server_only();
