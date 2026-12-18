-- Watch data comes only from the server (/api/health, the iPhone Shortcut): the app may read it, not write it.
drop policy owner on public.health_days;
create policy owner_read on public.health_days for select using (user_id = (select auth.uid()));
