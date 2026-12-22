-- ============================================================
-- GOLDEN KEY — kid entry links (Book of Life Kids, 2026-12-21)
-- Design: files/KID-ENTRY-LINKS-DESIGN-2026-12-20.md (Serg's rulings)
--
-- A parent issues a per-child key (link/QR). The key's raw token is
-- returned ONCE by kid_create_link / kid_reissue and never stored —
-- only md5 hashes live in the table. The child's PIN is hashed with
-- the token hash + link id as salt, and is only ever checked inside
-- kid_enter, which rate-limits (5 misses -> 15-minute lock).
-- Kid writes (listens, scores) go through grant-checked mirrors of
-- the account functions and land in the SAME tables under the
-- parent's profile + the child's ledger key. One ledger, no forks.
-- ============================================================

create table if not exists public.child_links (
  id           uuid primary key default gen_random_uuid(),
  child_id     uuid not null references public.children (id) on delete cascade,
  parent_id    uuid not null references public.profiles (id) on delete cascade,
  token_hash   text not null unique,
  pin_hash     text,
  rooms        jsonb not null default '{"classroom":true,"games":true,"coloring":true,"birthday":true,"listen":true,"books":true,"scroll":true,"growth":true,"barmitzvah":true}'::jsonb,
  attempts     int  not null default 0,
  locked_until timestamptz,
  grant_hash   text,
  grant_expires timestamptz,
  last_used_at timestamptz,
  revoked      boolean not null default false,
  created_at   timestamptz not null default now()
);

alter table public.child_links enable row level security;

-- The parent can READ their own links (panel state). All writes go
-- through the security-definer functions below.
drop policy if exists child_links_parent_read on public.child_links;
create policy child_links_parent_read on public.child_links
  for select to authenticated
  using (parent_id = auth.uid());

-- ---------- helpers ----------

create or replace function public._kid_link_by_token(p_token text)
returns public.child_links
language sql security definer set search_path = public
as $$
  select * from public.child_links
  where token_hash = md5(coalesce(p_token, '')) limit 1;
$$;

create or replace function public._kid_full_access(p_profile uuid)
returns boolean
language sql security definer set search_path = public
as $$
  select coalesce(
    (select role = 'owner' from public.profiles where id = p_profile), false)
  or exists (
    select 1 from public.memberships m
    where m.profile_id = p_profile and m.status = 'active'
      and (m.current_period_end is null or m.current_period_end > now())
  );
$$;

create or replace function public._kid_child_key(c public.children)
returns text
language sql immutable
as $$ select lower(btrim(c.name)) || '|' || coalesce(c.birth_date::text, ''); $$;

create or replace function public._kid_grant_payload(l public.child_links, c public.children, p_grant text)
returns jsonb
language sql security definer set search_path = public
as $$
  select jsonb_build_object(
    'grant', p_grant,
    'first_name', split_part(c.name, ' ', 1),
    'child_key', public._kid_child_key(c),
    'lane', c.lane,
    'rooms', l.rooms,
    'full_access', public._kid_full_access(l.parent_id)
  );
$$;

-- ---------- parent side (authenticated) ----------

create or replace function public.kid_create_link(p_child_id uuid, p_rooms jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  c public.children;
  tok text;
  lid uuid;
begin
  if uid is null then raise exception 'sign-in required'; end if;
  select * into c from public.children where id = p_child_id and parent_id = uid;
  if not found then raise exception 'child not found for this account'; end if;
  tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.child_links (child_id, parent_id, token_hash, rooms)
  values (c.id, uid, md5(tok), coalesce(p_rooms, '{"classroom":true,"games":true,"coloring":true,"birthday":true,"listen":true,"books":true,"scroll":true,"growth":true,"barmitzvah":true}'::jsonb))
  returning id into lid;
  return jsonb_build_object('link_id', lid, 'token', tok);
end;
$$;

create or replace function public.kid_reissue(p_link_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  tok text;
begin
  if uid is null then raise exception 'sign-in required'; end if;
  tok := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  update public.child_links
     set token_hash = md5(tok), revoked = false, attempts = 0,
         locked_until = null, grant_hash = null, grant_expires = null
   where id = p_link_id and parent_id = uid;
  if not found then raise exception 'link not found for this account'; end if;
  return jsonb_build_object('link_id', p_link_id, 'token', tok);
end;
$$;

create or replace function public.kid_set_rooms(p_link_id uuid, p_rooms jsonb)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign-in required'; end if;
  update public.child_links set rooms = p_rooms
   where id = p_link_id and parent_id = uid;
  if not found then raise exception 'link not found for this account'; end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.kid_reset_pin(p_link_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign-in required'; end if;
  update public.child_links
     set pin_hash = null, attempts = 0, locked_until = null,
         grant_hash = null, grant_expires = null
   where id = p_link_id and parent_id = uid;
  if not found then raise exception 'link not found for this account'; end if;
  return jsonb_build_object('ok', true);
end;
$$;

create or replace function public.kid_revoke(p_link_id uuid)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'sign-in required'; end if;
  update public.child_links
     set revoked = true, grant_hash = null, grant_expires = null
   where id = p_link_id and parent_id = uid;
  if not found then raise exception 'link not found for this account'; end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- ---------- kid side (anon-callable, token+PIN checked inside) ----------

create or replace function public.kid_enter(p_token text, p_pin text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  l public.child_links;
  c public.children;
  g text;
begin
  select * into l from public.child_links
   where token_hash = md5(coalesce(p_token, '')) limit 1;
  if not found then return jsonb_build_object('status', 'notfound'); end if;
  if l.revoked then return jsonb_build_object('status', 'revoked'); end if;
  if l.locked_until is not null and l.locked_until > now() then
    return jsonb_build_object('status', 'locked');
  end if;
  if p_pin is null or p_pin !~ '^\d{4}$' then
    return jsonb_build_object('status', 'badpin');
  end if;

  if l.pin_hash is null then
    -- First open = claim: she sets her own PIN.
    update public.child_links
       set pin_hash = md5(l.token_hash || ':' || p_pin || ':' || l.id::text),
           attempts = 0, last_used_at = now()
     where id = l.id;
    l.pin_hash := 'set';
  elsif l.pin_hash <> md5(l.token_hash || ':' || p_pin || ':' || l.id::text) then
    if l.attempts + 1 >= 5 then
      update public.child_links
         set attempts = 0, locked_until = now() + interval '15 minutes'
       where id = l.id;
      return jsonb_build_object('status', 'locked');
    end if;
    update public.child_links set attempts = attempts + 1 where id = l.id;
    return jsonb_build_object('status', 'wrong', 'tries_left', 5 - (l.attempts + 1));
  end if;

  -- Success: issue a 12-hour grant.
  g := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  update public.child_links
     set grant_hash = md5(g), grant_expires = now() + interval '12 hours',
         attempts = 0, last_used_at = now()
   where id = l.id
   returning * into l;
  select * into c from public.children where id = l.child_id;
  return jsonb_build_object('status', 'ok')
         || public._kid_grant_payload(l, c, g);
end;
$$;

create or replace function public._kid_check(p_token text, p_grant text)
returns public.child_links
language plpgsql security definer set search_path = public
as $$
declare l public.child_links;
begin
  select * into l from public.child_links
   where token_hash = md5(coalesce(p_token, ''))
     and grant_hash = md5(coalesce(p_grant, ''))
     and grant_expires > now()
     and not revoked
   limit 1;
  return l;
end;
$$;

create or replace function public.kid_check(p_token text, p_grant text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  l public.child_links;
  c public.children;
begin
  l := public._kid_check(p_token, p_grant);
  if l.id is null then return jsonb_build_object('status', 'nogood'); end if;
  select * into c from public.children where id = l.child_id;
  return jsonb_build_object('status', 'ok')
         || public._kid_grant_payload(l, c, p_grant);
end;
$$;

-- Kid listen: same table, same weekly cap, counted against the FAMILY.
create or replace function public.kid_record_listen(p_token text, p_grant text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  l public.child_links;
  uid uuid;
  wk  date := date_trunc('week', current_date)::date;
  lim int;
  is_member boolean;
  used int;
begin
  l := public._kid_check(p_token, p_grant);
  if l.id is null then raise exception 'kid grant not valid'; end if;
  uid := l.parent_id;
  is_member := public._kid_full_access(uid);

  insert into public.listens (profile_id, week_start, count)
  values (uid, wk, 0)
  on conflict (profile_id, week_start) do nothing;

  if is_member then
    update public.listens set count = count + 1
      where profile_id = uid and week_start = wk
      returning count into used;
    return jsonb_build_object('allowed', true, 'member', true,
                              'used', used, 'limit', null);
  end if;

  select coalesce((select (value)::int from public.settings
                   where key = 'free_listens_per_week'), 3) into lim;
  select count into used from public.listens
    where profile_id = uid and week_start = wk
    for update;
  if used >= lim then
    return jsonb_build_object('allowed', false, 'member', false,
                              'used', used, 'limit', lim);
  end if;
  update public.listens set count = count + 1
    where profile_id = uid and week_start = wk
    returning count into used;
  return jsonb_build_object('allowed', true, 'member', false,
                            'used', used, 'limit', lim);
end;
$$;

-- Kid score: same store as record_game_score, key derived server-side
-- from the link's child, so a kid session can only ever write her own.
create or replace function public.kid_record_score(p_token text, p_grant text,
                                                   p_game text, p_points int, p_stars int)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  l public.child_links;
  c public.children;
  ck text;
  prev int;
  nb boolean;
  tot int;
  cnt int;
begin
  l := public._kid_check(p_token, p_grant);
  if l.id is null then raise exception 'kid grant not valid'; end if;
  if p_game is null or length(p_game) > 40 then raise exception 'bad game'; end if;
  if p_points < 0 or p_points > 1000 or p_stars < 0 or p_stars > 5 then
    raise exception 'bad score';
  end if;
  select * into c from public.children where id = l.child_id;
  ck := public._kid_child_key(c);

  select best_points into prev from public.game_scores
   where profile_id = l.parent_id and child_key = ck and game_id = p_game;
  nb := (prev is null) or (p_points > prev);
  insert into public.game_scores (profile_id, child_key, game_id, best_points, best_stars, plays, last_played_at)
  values (l.parent_id, ck, p_game, p_points, p_stars, 1, now())
  on conflict (profile_id, child_key, game_id) do update
    set best_points = greatest(public.game_scores.best_points, excluded.best_points),
        best_stars  = greatest(public.game_scores.best_stars, excluded.best_stars),
        plays       = public.game_scores.plays + 1,
        last_played_at = now();
  insert into public.game_star_events (profile_id, child_key, game_id, stars, points)
  values (l.parent_id, ck, p_game, p_stars, p_points);
  select coalesce(sum(best_points), 0), count(*) into tot, cnt
    from public.game_scores where profile_id = l.parent_id and child_key = ck;
  return jsonb_build_object('best', greatest(coalesce(prev, 0), p_points),
                            'new_best', nb, 'total', tot, 'games', cnt);
end;
$$;

-- Grants: the kid functions are callable by anon (the token+PIN/grant
-- IS the credential); parent functions require an authenticated call.
grant execute on function public.kid_enter(text, text) to anon, authenticated;
grant execute on function public.kid_check(text, text) to anon, authenticated;
grant execute on function public.kid_record_listen(text, text) to anon, authenticated;
grant execute on function public.kid_record_score(text, text, text, int, int) to anon, authenticated;
grant execute on function public.kid_create_link(uuid, jsonb) to authenticated;
grant execute on function public.kid_reissue(uuid) to authenticated;
grant execute on function public.kid_set_rooms(uuid, jsonb) to authenticated;
grant execute on function public.kid_reset_pin(uuid) to authenticated;
grant execute on function public.kid_revoke(uuid) to authenticated;
