-- How many camps a course has, so a camp added before its first lesson survives a reload.
alter table courses add column camps int not null default 1 check (camps between 1 and 50);
