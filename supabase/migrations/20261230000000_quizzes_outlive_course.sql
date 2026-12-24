-- Quizzes outlive their course. Before: deleting a daily course and tapping Undo brought the course back without them,
-- which cleared today's failed attempts and the wait, and lost today's pass. The app can't read them to put them back.
-- They are still removed with the account (user_id).
alter table public.study_quizzes drop constraint study_quizzes_course_id_fkey;
