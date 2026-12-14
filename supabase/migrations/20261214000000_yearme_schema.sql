-- YearMe initial schema. Community data is never directly writable/readable from the browser.
-- Every client-visible action goes through an authenticated RPC or a verified Edge Function.
begin;

create table if not exists public.year_votes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  year smallint not null check (year between 1927 and 2026),
  score smallint not null check (score between 1 and 10),
  created_at timestamptz not null default now(),
  unique (user_id, year)
);
create index if not exists year_votes_year_idx on public.year_votes (year);

create table if not exists public.month_votes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  year smallint not null check (year between 1927 and 2026),
  month smallint not null check (month between 1 and 12),
  score smallint not null check (score between 1 and 10),
  created_at timestamptz not null default now(),
  unique (user_id, year, month)
);
create index if not exists month_votes_year_month_idx on public.month_votes (year, month);

create table if not exists public.year_comments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  year smallint not null check (year between 1927 and 2026),
  body text not null check (char_length(body) between 1 and 280),
  created_at timestamptz not null default now(),
  unique (user_id, year)
);
create index if not exists year_comments_year_created_idx on public.year_comments (year, created_at desc);

create table if not exists public.comment_upvotes (
  comment_id uuid not null references public.year_comments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create table if not exists public.comment_reports (
  comment_id uuid not null references public.year_comments(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null default 'community report',
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

-- Only HMAC fingerprints are retained. Never store the originating IP address.
create table if not exists public.rate_limit_buckets (
  bucket_key text not null,
  bucket_start bigint not null,
  hits integer not null default 0,
  primary key (bucket_key, bucket_start)
);

alter table public.year_votes enable row level security;
alter table public.month_votes enable row level security;
alter table public.year_comments enable row level security;
alter table public.comment_upvotes enable row level security;
alter table public.comment_reports enable row level security;
alter table public.rate_limit_buckets enable row level security;

revoke all on public.year_votes, public.month_votes, public.year_comments, public.comment_upvotes, public.comment_reports, public.rate_limit_buckets from anon, authenticated;
grant all on public.year_votes, public.month_votes, public.year_comments, public.comment_upvotes, public.comment_reports, public.rate_limit_buckets to service_role;

-- Internal write procedures: callable only with the Edge Function service role.
create or replace function public.consume_rate_limit(p_user_id uuid, p_ip_fingerprint text, p_action text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  user_bucket bigint := floor(extract(epoch from now()) / 60)::bigint;
  ip_bucket bigint := floor(extract(epoch from now()) / 3600)::bigint;
  user_hits integer;
  ip_hits integer;
begin
  if p_action not in ('submit-vote', 'submit-comment', 'comment-action') then raise exception 'Unsupported rate-limit action'; end if;
  insert into public.rate_limit_buckets(bucket_key, bucket_start, hits)
  values ('u:all:' || p_user_id::text, user_bucket, 1)
  on conflict (bucket_key, bucket_start) do update set hits = public.rate_limit_buckets.hits + 1
  returning hits into user_hits;

  insert into public.rate_limit_buckets(bucket_key, bucket_start, hits)
  values ('i:all:' || p_ip_fingerprint, ip_bucket, 1)
  on conflict (bucket_key, bucket_start) do update set hits = public.rate_limit_buckets.hits + 1
  returning hits into ip_hits;

  -- User-scoped limit is the effective throttle. The very high IP ceiling is only a
  -- coarse abuse guard, deliberately generous for schools, homes, libraries, and other shared networks.
  return user_hits <= 30 and ip_hits <= 10000;
end;
$$;

create or replace function public.insert_year_vote(p_user_id uuid, p_year integer, p_score integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.year_votes(user_id, year, score) values (p_user_id, p_year, p_score);
end;
$$;

create or replace function public.insert_month_vote(p_user_id uuid, p_year integer, p_month integer, p_score integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_year = extract(year from now())::integer and p_month > extract(month from now())::integer then
    raise exception 'Future months cannot be rated';
  end if;
  insert into public.month_votes(user_id, year, month, score) values (p_user_id, p_year, p_month, p_score);
end;
$$;

create or replace function public.insert_year_comment(p_user_id uuid, p_year integer, p_body text)
returns void language plpgsql security definer set search_path = '' as $$
declare normalized text;
begin
  if char_length(trim(p_body)) not between 1 and 280 then raise exception 'Comments must be 1 to 280 characters'; end if;
  normalized := regexp_replace(lower(trim(p_body)), '[^a-z0-9]+', ' ', 'g');
  if normalized ~ '(^| )(fuck|shit|bitch|asshole|cunt|motherfucker)( |$)' then raise exception 'Please edit the language in your comment'; end if;
  if not exists(select 1 from public.year_votes v where v.user_id = p_user_id and v.year = p_year) then
    raise exception 'Rate this year before commenting';
  end if;
  insert into public.year_comments(user_id, year, body) values (p_user_id, p_year, trim(p_body));
end;
$$;

create or replace function public.insert_comment_action(p_user_id uuid, p_comment_id uuid, p_action text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_action = 'upvote' then
    insert into public.comment_upvotes(comment_id, user_id) values (p_comment_id, p_user_id);
  elsif p_action = 'report' then
    insert into public.comment_reports(comment_id, user_id) values (p_comment_id, p_user_id);
  else
    raise exception 'Unsupported comment action';
  end if;
end;
$$;

-- Private per-user aggregate visibility: average/divisiveness appear only after the
-- current anonymous account has voted for the corresponding year. Aggregate counts are
-- okay to show before voting. A minimum of five votes is required before the average.
create or replace function public.get_year_overview()
returns table(year integer, avg_score numeric, vote_count bigint, comment_count bigint, divisiveness numeric, voted boolean)
language sql stable security definer set search_path = '' as $$
  select y.year::integer,
    case when mine.voted and stats.n >= 5 then round(stats.avg_score::numeric, 1) else null end,
    stats.n,
    coalesce(comments.n, 0),
    case when mine.voted and stats.n >= 5 then round(stats.spread::numeric, 2) else null end,
    mine.voted
  from generate_series(1927, 2026) as y(year)
  left join lateral (
    select true as voted from public.year_votes v where v.year = y.year and v.user_id = auth.uid() limit 1
  ) mine on true
  left join lateral (
    select count(*)::bigint as n, avg(v.score)::numeric as avg_score, stddev_samp(v.score)::numeric as spread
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
  if p_year not between 1927 and 2026 then raise exception 'Year out of range'; end if;
  select exists(select 1 from public.year_votes v where v.year = p_year and v.user_id = auth.uid()) into has_vote;

  select jsonb_build_object(
    'year', p_year,
    'has_voted', has_vote,
    'has_commented', exists(select 1 from public.year_comments c where c.year = p_year and c.user_id = auth.uid()),
    'my_vote', (select v.score from public.year_votes v where v.year = p_year and v.user_id = auth.uid()),
    'avg_score', case when has_vote and (select count(*) from public.year_votes v where v.year = p_year) >= 5
      then (select round(avg(v.score)::numeric, 1) from public.year_votes v where v.year = p_year) else null end,
    'vote_count', (select count(*) from public.year_votes v where v.year = p_year),
    'monthly', coalesce((
      select jsonb_agg(jsonb_build_object(
        'month', m.month,
        'avg_score', case when mine.my_vote is not null and agg.n >= 5 then round(agg.avg_score::numeric, 1) else null end,
        'vote_count', case when mine.my_vote is not null then agg.n else null end,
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

revoke all on function public.consume_rate_limit(uuid, text, text) from public, anon, authenticated;
revoke all on function public.insert_year_vote(uuid, integer, integer) from public, anon, authenticated;
revoke all on function public.insert_month_vote(uuid, integer, integer, integer) from public, anon, authenticated;
revoke all on function public.insert_year_comment(uuid, integer, text) from public, anon, authenticated;
revoke all on function public.insert_comment_action(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(uuid, text, text) to service_role;
grant execute on function public.insert_year_vote(uuid, integer, integer) to service_role;
grant execute on function public.insert_month_vote(uuid, integer, integer, integer) to service_role;
grant execute on function public.insert_year_comment(uuid, integer, text) to service_role;
grant execute on function public.insert_comment_action(uuid, uuid, text) to service_role;
revoke all on function public.get_year_overview() from public, anon;
revoke all on function public.get_year_snapshot(integer) from public, anon;
grant execute on function public.get_year_overview() to authenticated;
grant execute on function public.get_year_snapshot(integer) to authenticated;

-- Periodically clean stale opaque buckets; can also be run manually in the SQL editor.
create or replace function public.cleanup_rate_limit_buckets()
returns void language sql security definer set search_path = '' as $$
  delete from public.rate_limit_buckets where bucket_start < floor(extract(epoch from now()) / 3600)::bigint - 24;
$$;
revoke all on function public.cleanup_rate_limit_buckets() from public, anon, authenticated;
grant execute on function public.cleanup_rate_limit_buckets() to service_role;

commit;
