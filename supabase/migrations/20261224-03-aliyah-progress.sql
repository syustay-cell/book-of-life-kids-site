-- ============================================================================
-- 20261224-03 — Aliyah progress (per aliyah: step, child mark, rabbi mark)
-- ============================================================================
-- Phase 1, piece 4. Seven aliyot per child (1..7). Each aliyah climbs the
-- four steps the site teaches (bar-mitzvah.html "Four Steps Up, Seven
-- Times"):
--     1 Learn the words · 2 Learn the tune · 3 Sing it through · 4 Bimah-ready
-- step = the furthest step the child has reached (0..4).
--
-- Two marks, never mixed:
--   * child_mark  — the child''s own mark from her Golden Key session
--                   ('passed' | 'again'), written ONLY by kid_aliyah_push.
--   * rabbi_mark  — the Rabbi''s mark ('passed' | 'again'), written ONLY by
--                   the explicit rabbi_mark_aliyah call. Listening to a
--                   recording NEVER sets it; nothing auto-marks.
--
-- Sync from the kid session: kid_aliyah_pull / kid_aliyah_push use the
-- Golden Key _kid_check gate (same pattern as classroom progress).
-- Parents read their own child''s rows through parent_aliyah_pull; the
-- Rabbi reads them inside rabbi_dashboard (20261224-06).
--
-- RLS: select for parent / owner / linked rabbi (live F10 gate); NO client
-- write policies — every write is one of the RPCs below.
--
-- Status: CANDIDATE — apply before the bar-mitzvah / dashboard UI ships.
-- ============================================================================

create table if not exists public.aliyah_progress (
  child_id uuid not null references public.children (id) on delete cascade,
  aliyah int not null check (aliyah between 1 and 7),
  step int not null default 0 check (step between 0 and 4),
  child_mark text check (child_mark is null or child_mark in ('passed','again')),
  child_marked_at timestamptz,
  rabbi_mark text check (rabbi_mark is null or rabbi_mark in ('passed','again')),
  rabbi_marked_by uuid references public.profiles (id) on delete set null,
  rabbi_marked_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (child_id, aliyah)
);

comment on table public.aliyah_progress is
  'Per-child, per-aliyah practice progress: step 0..4 (Learn the words, Learn the tune, Sing it through, Bimah-ready), the child''s own mark (synced from the Golden Key session) and the Rabbi''s explicit mark. Listening never auto-marks.';

alter table public.aliyah_progress enable row level security;
revoke all on public.aliyah_progress from anon;
grant select on public.aliyah_progress to authenticated;

drop policy if exists aliyah_progress_select_parties on public.aliyah_progress;
create policy aliyah_progress_select_parties on public.aliyah_progress
  for select to authenticated
  using (
    public.current_user_verified()
    and (
      public.is_owner()
      or exists (
        select 1 from public.children c
        where c.id = aliyah_progress.child_id and c.parent_id = auth.uid()
      )
      or public._rabbi_link_ok(child_id)
    )
  );

-- Kid session: pull her own aliyah progress ----------------------------------
create or replace function public.kid_aliyah_pull(p_token text, p_grant text)
returns table (aliyah int, step int, child_mark text, child_marked_at timestamptz)
language plpgsql
security definer
set search_path = public
stable
as $$
declare l public.child_links;
begin
  l := public._kid_check(p_token, p_grant);
  if l.id is null then raise exception 'kid grant not valid'; end if;
  return query
    select ap.aliyah, ap.step, ap.child_mark, ap.child_marked_at
      from public.aliyah_progress ap
     where ap.child_id = l.child_id
     order by ap.aliyah;
end;
$$;
revoke execute on function public.kid_aliyah_pull(text, text) from public;
grant execute on function public.kid_aliyah_pull(text, text) to anon, authenticated;

-- Kid session: push one aliyah''s step / her own mark --------------------------
-- step only moves forward (greatest); the rabbi''s mark is NEVER touched.
create or replace function public.kid_aliyah_push(
  p_token text, p_grant text, p_aliyah int, p_step int, p_mark text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  l public.child_links;
  s int := coalesce(p_step, 0);
  m text := nullif(p_mark, '');
begin
  l := public._kid_check(p_token, p_grant);
  if l.id is null then raise exception 'kid grant not valid'; end if;
  if p_aliyah is null or p_aliyah < 1 or p_aliyah > 7 then
    raise exception 'aliyah must be 1..7';
  end if;
  if s < 0 or s > 4 then raise exception 'step must be 0..4'; end if;
  if m is not null and m not in ('passed','again') then
    raise exception 'mark must be passed or again';
  end if;
  insert into public.aliyah_progress
    (child_id, aliyah, step, child_mark, child_marked_at, updated_at)
  values
    (l.child_id, p_aliyah, s, m,
     case when m is not null then now() end, now())
  on conflict (child_id, aliyah) do update
    set step = greatest(public.aliyah_progress.step, excluded.step),
        child_mark = coalesce(excluded.child_mark, public.aliyah_progress.child_mark),
        child_marked_at = case when excluded.child_mark is not null
                               then now()
                               else public.aliyah_progress.child_marked_at end,
        updated_at = now();
  update public.child_links set last_used_at = now() where id = l.id;
  return jsonb_build_object('ok', true, 'aliyah', p_aliyah, 'step', s, 'child_mark', m);
end;
$$;
revoke execute on function public.kid_aliyah_push(text, text, int, int, text) from public;
grant execute on function public.kid_aliyah_push(text, text, int, int, text) to anon, authenticated;

-- Parent: read one of their children''s aliyah progress -----------------------
create or replace function public.parent_aliyah_pull(p_child uuid)
returns table (aliyah int, step int, child_mark text, child_marked_at timestamptz,
               rabbi_mark text, rabbi_marked_at timestamptz)
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  me uuid := auth.uid();
  c public.children;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  select * into c from public.children where id = p_child and parent_id = me;
  if not found then raise exception 'child not found for this account'; end if;
  return query
    select ap.aliyah, ap.step, ap.child_mark, ap.child_marked_at,
           ap.rabbi_mark, ap.rabbi_marked_at
      from public.aliyah_progress ap
     where ap.child_id = p_child
     order by ap.aliyah;
end;
$$;
revoke execute on function public.parent_aliyah_pull(uuid) from public, anon;
grant execute on function public.parent_aliyah_pull(uuid) to authenticated;

-- Rabbi: the explicit passed / again mark -------------------------------------
-- Runs only through the live F10 gate. Does NOT touch the child''s step or
-- mark. Listening is a separate action and never calls this.
create or replace function public.rabbi_mark_aliyah(
  p_child uuid, p_aliyah int, p_mark text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  m text := nullif(p_mark, '');
  ap public.aliyah_progress;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if not public._rabbi_link_ok(p_child) then
    raise exception 'not your linked student';
  end if;
  if p_aliyah is null or p_aliyah < 1 or p_aliyah > 7 then
    raise exception 'aliyah must be 1..7';
  end if;
  if m is not null and m not in ('passed','again') then
    raise exception 'mark must be passed or again';
  end if;
  insert into public.aliyah_progress
    (child_id, aliyah, rabbi_mark, rabbi_marked_by, rabbi_marked_at, updated_at)
  values
    (p_child, p_aliyah, m,
     case when m is not null then me end,
     case when m is not null then now() end, now())
  on conflict (child_id, aliyah) do update
    set rabbi_mark = excluded.rabbi_mark,
        rabbi_marked_by = excluded.rabbi_marked_by,
        rabbi_marked_at = excluded.rabbi_marked_at,
        updated_at = now()
  returning * into ap;
  return jsonb_build_object('ok', true, 'aliyah', ap.aliyah, 'step', ap.step,
                            'rabbi_mark', ap.rabbi_mark, 'rabbi_marked_at', ap.rabbi_marked_at);
end;
$$;
revoke execute on function public.rabbi_mark_aliyah(uuid, int, text) from public, anon;
grant execute on function public.rabbi_mark_aliyah(uuid, int, text) to authenticated;
