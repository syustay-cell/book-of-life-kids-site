-- =====================================================================
-- Book of Life Kids — the Games System (Serg's GO, 2026-12-20 night)
-- One score store for every game on /play: points, per-game bests, a
-- headline total, score cards, and family links for card sharing.
-- Design: files/GAME-SCORES-SYSTEM-DESIGN-2026-12-20.md
-- Apply order: 01 (tables) -> 02 (RLS) -> 03 (functions). Idempotent.
-- =====================================================================

-- ---------- 01: tables ----------
create table if not exists public.game_scores (
  id             uuid primary key default gen_random_uuid(),
  profile_id     uuid not null references public.profiles(id) on delete cascade,
  child_key      text not null default '',   -- ledger key name|birthDate; '' = the account holder
  game_id        text not null,              -- the game's prefix (ws1, mm2, jg1, game-jigsaw, ...)
  best_points    int  not null default 0,
  best_stars     int  not null default 0,
  plays          int  not null default 0,
  last_played_at timestamptz not null default now(),
  unique (profile_id, child_key, game_id)
);
create index if not exists game_scores_profile_idx on public.game_scores(profile_id);

-- Score cards: a rendered share card's record (the brag). The PNG is
-- rendered on the device; this row is what the family shelf shows.
create table if not exists public.score_cards (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  child_key   text not null default '',
  child_name  text not null default '',      -- first name only, or '' = anonymous
  game_id     text not null,
  game_name   text not null,
  points      int  not null,
  created_at  timestamptz not null default now()
);
create index if not exists score_cards_profile_idx on public.score_cards(profile_id, created_at desc);

-- Family links: parent-approved connections between accounts, so score
-- cards can travel between siblings/cousins/family. Both sides act:
-- one account invites (by the other account's email), the other
-- accepts in its own panel. Either side can remove the link.
create table if not exists public.family_links (
  id           uuid primary key default gen_random_uuid(),
  inviter_id   uuid not null references public.profiles(id) on delete cascade,
  invitee_id   uuid references public.profiles(id) on delete cascade,
  invitee_email text not null,
  status       text not null default 'pending' check (status in ('pending','accepted')),
  created_at   timestamptz not null default now(),
  unique (inviter_id, invitee_email)
);
create index if not exists family_links_invitee_idx on public.family_links(invitee_id);
create index if not exists family_links_email_idx on public.family_links(invitee_email);

-- ---------- 02: RLS ----------
alter table public.game_scores  enable row level security;
alter table public.score_cards  enable row level security;
alter table public.family_links enable row level security;

-- game_scores: writes happen ONLY through record_game_score(); a family
-- reads its own rows (the panel + the Play chip).
drop policy if exists game_scores_read_own on public.game_scores;
create policy game_scores_read_own on public.game_scores
  for select using (profile_id = auth.uid());

-- score_cards: the owner inserts/reads/deletes its own; accepted family
-- links can READ each other's cards (the family shelf).
drop policy if exists score_cards_own on public.score_cards;
create policy score_cards_own on public.score_cards
  for all using (profile_id = auth.uid()) with check (profile_id = auth.uid());
drop policy if exists score_cards_family_read on public.score_cards;
create policy score_cards_family_read on public.score_cards
  for select using (
    exists (
      select 1 from public.family_links l
      where l.status = 'accepted'
        and ((l.inviter_id = auth.uid() and l.invitee_id = score_cards.profile_id)
          or (l.invitee_id = auth.uid() and l.inviter_id = score_cards.profile_id))
    )
  );

-- family_links: you see links you sent or that name you; you insert as
-- the inviter; the invitee accepts (update); either side deletes.
drop policy if exists family_links_read on public.family_links;
create policy family_links_read on public.family_links
  for select using (
    inviter_id = auth.uid() or invitee_id = auth.uid()
    or invitee_email = (select email from public.profiles where id = auth.uid())
  );
drop policy if exists family_links_insert on public.family_links;
create policy family_links_insert on public.family_links
  for insert with check (inviter_id = auth.uid());
drop policy if exists family_links_update on public.family_links;
create policy family_links_update on public.family_links
  for update using (invitee_id = auth.uid() or invitee_email = (select email from public.profiles where id = auth.uid()));
drop policy if exists family_links_delete on public.family_links;
create policy family_links_delete on public.family_links
  for delete using (inviter_id = auth.uid() or invitee_id = auth.uid());

-- ---------- 03: functions ----------
-- record_game_score(game, points, stars, child): the record_listen
-- pattern. Verified accounts only. Upserts the per-game best (a score
-- replaces the best only when it beats it), counts the play, and
-- returns the player's standing: { best, new_best, total, games }.
-- total = the SUM of per-game bests for this (profile, child) — the
-- headline high score. Replays grow you only by beating yourself.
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
