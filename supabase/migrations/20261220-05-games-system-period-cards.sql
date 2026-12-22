-- =====================================================================
-- Games System amendment — dated star events for the PERIOD cards
-- (Serg, 2026-12-20 night): a WEEKLY and a MONTHLY card show the
-- child's accumulated STARS for the period, across games + classroom.
-- Games stars are dated here, server-side. Classroom stars are dated
-- in the ledger itself (letters: doneDates; words: correctDates).
-- Apply AFTER games-system.sql. Idempotent.
-- =====================================================================

create table if not exists public.game_star_events (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  child_key  text not null default '',
  game_id    text not null,
  stars      int  not null default 0,
  points     int  not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists game_star_events_profile_idx
  on public.game_star_events(profile_id, child_key, created_at);

alter table public.game_star_events enable row level security;
drop policy if exists game_star_events_read_own on public.game_star_events;
create policy game_star_events_read_own on public.game_star_events
  for select using (profile_id = auth.uid());
-- inserts happen only inside record_game_score() (security definer).

-- record_game_score, amended: also write the dated event.
create or replace function public.record_game_score(
  p_game text, p_points int, p_stars int, p_child text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  prev int;
  nb boolean := false;
  tot int;
  gms int;
begin
  if uid is null then raise exception 'sign-in required'; end if;
  if not public.current_user_verified() then
    raise exception 'email verification required';
  end if;
  if p_game is null or length(p_game) = 0 or length(p_game) > 40 then
    raise exception 'bad game';
  end if;
  if p_points is null or p_points < 0 or p_points > 1000 then
    raise exception 'bad points';
  end if;
  if p_stars is null or p_stars < 0 or p_stars > 5 then
    raise exception 'bad stars';
  end if;
  if p_child is null then p_child := ''; end if;
  if length(p_child) > 120 then raise exception 'bad child'; end if;

  select best_points into prev from public.game_scores
   where profile_id = uid and child_key = p_child and game_id = p_game;
  nb := (prev is null) or (p_points > prev);

  insert into public.game_scores (profile_id, child_key, game_id, best_points, best_stars, plays, last_played_at)
  values (uid, p_child, p_game, p_points, p_stars, 1, now())
  on conflict (profile_id, child_key, game_id) do update
    set best_points = greatest(public.game_scores.best_points, excluded.best_points),
        best_stars  = greatest(public.game_scores.best_stars, excluded.best_stars),
        plays       = public.game_scores.plays + 1,
        last_played_at = now();

  insert into public.game_star_events (profile_id, child_key, game_id, stars, points)
  values (uid, p_child, p_game, p_stars, p_points);

  select coalesce(sum(best_points),0), count(*) into tot, gms
    from public.game_scores where profile_id = uid and child_key = p_child;

  return jsonb_build_object(
    'best', greatest(coalesce(prev,0), p_points),
    'new_best', nb,
    'total', tot,
    'games', gms
  );
end;
$$;
