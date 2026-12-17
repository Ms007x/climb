-- Rupees by default; accounts still on the old '$' default move to '₹'.
alter table public.profiles alter column currency set default '₹';
update public.profiles set currency = '₹' where currency = '$';
