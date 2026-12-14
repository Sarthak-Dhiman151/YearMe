-- Upgrade earlier YearMe installations from the original 1–10 scale to the shared
-- five-face 1–5 scale. Fresh installs already use 1–5 in the initial schema; this
-- migration leaves those votes untouched. Existing 1–10 votes map to five equal bands.
begin;

do $$
begin
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.year_votes'::regclass
      and conname = 'year_votes_score_check'
      and pg_get_constraintdef(oid) like '%10%'
  ) then
    update public.year_votes set score = ((score + 1) / 2)::smallint;
  end if;
  if exists (
    select 1 from pg_constraint
    where conrelid = 'public.month_votes'::regclass
      and conname = 'month_votes_score_check'
      and pg_get_constraintdef(oid) like '%10%'
  ) then
    update public.month_votes set score = ((score + 1) / 2)::smallint;
  end if;
end;
$$;

alter table public.year_votes drop constraint if exists year_votes_score_check;
alter table public.year_votes add constraint year_votes_score_check check (score between 1 and 5);
alter table public.month_votes drop constraint if exists month_votes_score_check;
alter table public.month_votes add constraint month_votes_score_check check (score between 1 and 5);

commit;
