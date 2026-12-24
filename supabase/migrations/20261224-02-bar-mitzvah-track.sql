-- ============================================================================
-- 20261224-02 — Bar Mitzvah track (one per child)
-- ============================================================================
-- Phase 1, piece 3. One row per child (bar/bat Mitzvah track):
--   * reading_parsha + ceremony_date — the CONFIRMED track. The Rabbi sets
--     or changes them (bm_confirm) and is recorded as confirmed_by.
--   * suggested_reading_parsha + suggested_ceremony_date — what the site''s
--     browser finder worked out. The browser calculation is ONLY a
--     suggestion: it never writes the confirmed fields. The family may
--     save it with bm_save_suggestion.
--   * birth_parsha stays on public.children (the Parsha of the week of
--     birth) — a different fact, never overwritten by the track.
--   * readiness — the Rabbi''s readiness mark for the student
--     (not_ready | almost | ready), set with bm_set_readiness.
--
-- RLS: select for the child''s parent, the owner, or a rabbi passing the
-- live F10 gate (_rabbi_link_ok). No client write policies — writes go
-- through the SECURITY DEFINER functions below only.
--
-- Status: CANDIDATE — apply before the dashboard / bar-mitzvah UI ships.
-- ============================================================================

create table if not exists public.bar_mitzvah_tracks (
  child_id uuid primary key references public.children (id) on delete cascade,
  reading_parsha text,
  ceremony_date date,
  confirmed_by uuid references public.profiles (id) on delete set null,
  confirmed_at timestamptz,
  suggested_reading_parsha text,
  suggested_ceremony_date date,
  suggested_by uuid references public.profiles (id) on delete set null,
  suggested_at timestamptz,
  readiness text check (readiness is null or readiness in ('not_ready','almost','ready')),
  readiness_by uuid references public.profiles (id) on delete set null,
  readiness_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.bar_mitzvah_tracks is
  'One Bar/Bat Mitzvah track per child. reading_parsha/ceremony_date are CONFIRMED by the Rabbi (confirmed_by); suggested_* is the browser calculation, kept only as a suggestion. birth_parsha lives on children and stays distinct.';

drop trigger if exists bar_mitzvah_tracks_touch on public.bar_mitzvah_tracks;
create trigger bar_mitzvah_tracks_touch before update on public.bar_mitzvah_tracks
  for each row execute function public.touch_updated_at();

alter table public.bar_mitzvah_tracks enable row level security;
revoke all on public.bar_mitzvah_tracks from anon;
grant select on public.bar_mitzvah_tracks to authenticated;

drop policy if exists bm_tracks_select_parties on public.bar_mitzvah_tracks;
create policy bm_tracks_select_parties on public.bar_mitzvah_tracks
  for select to authenticated
  using (
    public.current_user_verified()
    and (
      public.is_owner()
      or exists (
        select 1 from public.children c
        where c.id = bar_mitzvah_tracks.child_id
          and c.parent_id = auth.uid()
      )
      or public._rabbi_link_ok(child_id)
    )
  );

-- Family saves the browser suggestion (never the confirmed fields) ------------
create or replace function public.bm_save_suggestion(
  p_child uuid, p_reading_parsha text, p_ceremony_date date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  c public.children;
  t public.bar_mitzvah_tracks;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  select * into c from public.children where id = p_child and parent_id = me;
  if not found then raise exception 'child not found for this account'; end if;
  if c.removed_at is not null then raise exception 'child is removed'; end if;
  if p_reading_parsha is null or btrim(p_reading_parsha) = '' then
    raise exception 'reading parsha is required';
  end if;
  insert into public.bar_mitzvah_tracks as t
    (child_id, suggested_reading_parsha, suggested_ceremony_date, suggested_by, suggested_at)
  values
    (p_child, btrim(p_reading_parsha), p_ceremony_date, me, now())
  on conflict (child_id) do update
    set suggested_reading_parsha = excluded.suggested_reading_parsha,
        suggested_ceremony_date = excluded.suggested_ceremony_date,
        suggested_by = excluded.suggested_by,
        suggested_at = excluded.suggested_at
  returning * into t;
  return jsonb_build_object('ok', true,
    'reading_parsha', t.reading_parsha,
    'ceremony_date', t.ceremony_date,
    'suggested_reading_parsha', t.suggested_reading_parsha,
    'suggested_ceremony_date', t.suggested_ceremony_date,
    'confirmed', t.confirmed_at is not null);
end;
$$;
revoke execute on function public.bm_save_suggestion(uuid, text, date) from public, anon;
grant execute on function public.bm_save_suggestion(uuid, text, date) to authenticated;

-- Rabbi confirms / changes the reading Parsha and ceremony date ---------------
create or replace function public.bm_confirm(
  p_child uuid, p_reading_parsha text, p_ceremony_date date)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  t public.bar_mitzvah_tracks;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if not public._rabbi_link_ok(p_child) then
    raise exception 'not your linked student';
  end if;
  if p_reading_parsha is null or btrim(p_reading_parsha) = '' then
    raise exception 'reading parsha is required';
  end if;
  insert into public.bar_mitzvah_tracks as t
    (child_id, reading_parsha, ceremony_date, confirmed_by, confirmed_at)
  values
    (p_child, btrim(p_reading_parsha), p_ceremony_date, me, now())
  on conflict (child_id) do update
    set reading_parsha = excluded.reading_parsha,
        ceremony_date = excluded.ceremony_date,
        confirmed_by = excluded.confirmed_by,
        confirmed_at = excluded.confirmed_at
  returning * into t;
  return jsonb_build_object('ok', true,
    'reading_parsha', t.reading_parsha,
    'ceremony_date', t.ceremony_date,
    'confirmed_by', t.confirmed_by,
    'confirmed_at', t.confirmed_at);
end;
$$;
revoke execute on function public.bm_confirm(uuid, text, date) from public, anon;
grant execute on function public.bm_confirm(uuid, text, date) to authenticated;

-- Rabbi readiness mark --------------------------------------------------------
create or replace function public.bm_set_readiness(p_child uuid, p_readiness text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if not public._rabbi_link_ok(p_child) then
    raise exception 'not your linked student';
  end if;
  if p_readiness is not null and p_readiness not in ('not_ready','almost','ready') then
    raise exception 'readiness must be not_ready, almost or ready';
  end if;
  insert into public.bar_mitzvah_tracks (child_id, readiness, readiness_by, readiness_at)
  values (p_child, p_readiness, case when p_readiness is not null then me end,
          case when p_readiness is not null then now() end)
  on conflict (child_id) do update
    set readiness = excluded.readiness,
        readiness_by = excluded.readiness_by,
        readiness_at = excluded.readiness_at;
  return jsonb_build_object('ok', true, 'readiness', p_readiness);
end;
$$;
revoke execute on function public.bm_set_readiness(uuid, text) from public, anon;
grant execute on function public.bm_set_readiness(uuid, text) to authenticated;
