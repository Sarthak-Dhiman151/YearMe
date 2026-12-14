-- Expand supported year history to 1700 while keeping the same aggregate-only reads.
begin;

alter table public.year_votes drop constraint if exists year_votes_year_check;
alter table public.year_votes add constraint year_votes_year_range check (year between 1700 and 2026);
alter table public.month_votes drop constraint if exists month_votes_year_check;
alter table public.month_votes add constraint month_votes_year_range check (year between 1700 and 2026);
alter table public.year_comments drop constraint if exists year_comments_year_check;
alter table public.year_comments add constraint year_comments_year_range check (year between 1700 and 2026);

-- Publish per-year averages after the five-vote threshold and add raw aggregate sums
-- so the decade row can be computed from all real votes, including sparse years.
drop function if exists public.get_year_overview();
create function public.get_year_overview()
returns table(year integer, avg_score numeric, vote_count bigint, comment_count bigint, divisiveness numeric, voted boolean, score_sum numeric)
language sql stable security definer set search_path = '' as $$
  select y.year::integer,
    case when stats.n >= 5 then round(stats.avg_score::numeric, 1) else null end,
    stats.n,
    coalesce(comments.n, 0),
    case when stats.n >= 5 then round(stats.spread::numeric, 2) else null end,
    coalesce(mine.voted, false),
    stats.score_sum
  from generate_series(1700, 2026) as y(year)
  left join lateral (
    select true as voted from public.year_votes v where v.year = y.year and v.user_id = auth.uid() limit 1
  ) mine on true
  left join lateral (
    select count(*)::bigint as n, avg(v.score)::numeric as avg_score,
      stddev_samp(v.score)::numeric as spread, sum(v.score)::numeric as score_sum
    from public.year_votes v where v.year = y.year
  ) stats on true
  left join lateral (
    select count(*)::bigint as n from public.year_comments c where c.year = y.year
  ) comments on true
  order by y.year;
$$;

create or replace function public.get_year_snapshot(p_year integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  has_vote boolean;
  result jsonb;
begin
  if auth.uid() is null then raise exception 'Anonymous authentication required'; end if;
  if p_year not between 1700 and 2026 then raise exception 'Year out of range'; end if;
  select exists(select 1 from public.year_votes v where v.year = p_year and v.user_id = auth.uid()) into has_vote;

  select jsonb_build_object(
    'year', p_year,
    'has_voted', has_vote,
    'has_commented', exists(select 1 from public.year_comments c where c.year = p_year and c.user_id = auth.uid()),
    'my_vote', (select v.score from public.year_votes v where v.year = p_year and v.user_id = auth.uid()),
    'avg_score', case when (select count(*) from public.year_votes v where v.year = p_year) >= 5
      then (select round(avg(v.score)::numeric, 1) from public.year_votes v where v.year = p_year) else null end,
    'vote_count', (select count(*) from public.year_votes v where v.year = p_year),
    'monthly', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', m.month,
        'avg_score', case when agg.n >= 5 then round(agg.avg_score::numeric, 1) else null end,
        'vote_count', agg.n,
        'my_vote', mine.my_vote
      ) order by m.month)
      from generate_series(1, case when p_year = extract(year from now())::integer then extract(month from now())::integer else 12 end) m(month)
      left join lateral (select v.score as my_vote from public.month_votes v where v.year = p_year and v.month = m.month and v.user_id = auth.uid() limit 1) mine on true
      left join lateral (select count(*)::bigint as n, avg(v.score)::numeric as avg_score from public.month_votes v where v.year = p_year and v.month = m.month) agg on true
    ), '[]'::jsonb),
    'comments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'body', c.body, 'created_at', c.created_at,
        'upvotes', (select count(*) from public.comment_upvotes u where u.comment_id = c.id),
        'has_upvoted', exists(select 1 from public.comment_upvotes u where u.comment_id = c.id and u.user_id = auth.uid())
      ) order by (select count(*) from public.comment_upvotes u where u.comment_id = c.id) desc, c.created_at desc)
      from public.year_comments c where c.year = p_year
        and (select count(*) from public.comment_reports r where r.comment_id = c.id) < 5
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

revoke all on function public.get_year_overview() from public, anon;
grant execute on function public.get_year_overview() to authenticated;

commit;
