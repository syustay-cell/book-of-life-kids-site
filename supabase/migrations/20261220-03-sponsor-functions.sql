-- ============================================================================
-- Book of Life Kids — Sponsor lane: functions
-- APPLIED 2026-12-21 (tables, RLS, functions live; meter verified anon-callable, tables 401 to anon). Run AFTER 01 and 02.
--
-- Two functions:
--   * sponsor_meter()            — the PUBLIC feed behind the meter on
--                                  sponsor.html / index.html / shop.html.
--   * run_daily_sponsor_release()— the release job's database half.
--                                  service_role ONLY. See 04 for the job
--                                  design, the email step, and the rules
--                                  it must never break.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- sponsor_meter() — aggregate counts ONLY, callable by anyone (including
-- signed-out visitors), because the meter sits on public pages.
--
-- This is a deliberate, narrow exception to the base file's "anon gets
-- nothing" posture, and it is safe for exactly three reasons:
--   1. It takes no parameters — there is nothing to probe with.
--   2. It returns three pooled counts of BOOKS and TRACKS (the meter
--      counts books, never dollars, never families). No row, name,
--      email, date, or per-anything slice ever leaves this function.
--   3. It is SECURITY DEFINER over tables anon cannot touch directly.
--
-- The metrics match the live page exactly (tzedakah.js / sponsor.html
-- data-meter keys):
--   books_sponsored           -> booksSponsored
--   books_delivered           -> booksDelivered
--   bar_mitzvah_tracks        -> barMitzvahTracks
--
-- HONESTY RULE: these are true counts from the tables, so an unfunded
-- pool reads 0 — the honest zeros the page launched with. Nothing here
-- is rounded, estimated, or seeded.
--
-- OPEN QUESTION (flagged for the wiring session, not silently decided):
-- the base sponsor_overview() SUPPRESSES counts below the cohort minimum
-- (settings.sponsor_cohort_minimum, hard floor 5) so a small count can
-- never point at one family. sponsor_meter() deliberately does NOT
-- suppress: the counts are of books/tracks pooled across all sponsors —
-- not a cohort slice — and the live page copy promises "every number
-- here is a real count." If Serg prefers suppression here too, add the
-- same greatest(min,5) gate and let the page render suppressed as "—".
-- ---------------------------------------------------------------------------
create or replace function public.sponsor_meter()
returns table (metric text, value bigint)
language sql
stable
security definer
set search_path = public
as $$
  select 'books_sponsored', count(*)
    from public.sponsor_units where kind = 'book'
  union all
  select 'books_delivered', count(*)
    from public.sponsor_assignments where kind = 'book'
  union all
  select 'bar_mitzvah_tracks', count(*)
    from public.sponsor_units where kind = 'bar_mitzvah_track';
$$;

-- Exposure (base Finding 6 pattern: revoke the PUBLIC default first).
-- anon IS granted here — the one intentional anon grant in the system,
-- for the reasons above.
revoke execute on function public.sponsor_meter() from public;
grant  execute on function public.sponsor_meter() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- run_daily_sponsor_release(p_books jsonb) — the daily 8:00 AM ET release.
--
-- Called ONLY by the job runner as service_role (see 04). Never exposed
-- to anon or authenticated: it returns recipient emails, which exist
-- solely so the runner can send the release email.
--
-- p_books: the current book candidates, in preference order, as
--   [{"book_key":"vayechi-5-12","lane":"5-12"}, ...]
-- The runner supplies it (this week's book first, then next week's, per
-- the plan: a family that already owns this week's book rolls to next
-- week's and can receive it before it hits the shop). lane matches
-- public.children.lane; a book is assigned to a child of that lane who
-- does not have it yet. If no candidate fits a family, the family keeps
-- its place and is skipped THIS run — never re-ordered, never dropped.
--
-- Rules enforced here, in the database (not in the runner):
--   * Line order: families are visited strictly by sponsor_list.joined_at.
--   * One book per family per day (settings.sponsor_release_per_family_
--     per_day, default 1 — "for now"), counting today's assignments.
--   * No duplicates: a family never gets the same book_key twice (also
--     backstopped by the unique index in 01). NOTE: this checks books
--     received through THIS lane. Books a family BOUGHT are not in the
--     database yet — there is no orders table in the base schema; the
--     runner must keep excluding shop-bought books until one exists
--     (see 04, "Known seams").
--   * Pool honesty: a release happens only against a real 'available'
--     unit, oldest first. Empty pool = zero releases, zero emails, and
--     the returned set is empty — the meter simply does not move.
--   * Digital first: every assignment is stamped digital_sent_at = now()
--     (the book opens in the family's account that morning);
--     printed_sent_at is stamped later by fulfillment, never here.
--   * Tracks: a 'bar_mitzvah_track' unit goes to the first waiting
--     family (line order) with a '12+' child who has no track yet —
--     one track per child, ever. Tracks do not consume the daily book
--     cap; they are their own lane (plan §8).
--   * Kill switch: settings.sponsor_release_enabled = false -> no-op.
--   * Nothing here ends, pauses, or shortens anything a family already
--     received. This function only INSERTs assignments and marks units
--     assigned. A sponsored family is never cut mid-term — there is no
--     code path in this backend that could do it.
--
-- Returns one row per release for the email step:
--   (assignment_id, profile_id, email, kind, book_key, child_id)
-- The runner emails each family ("A book is on its way to your family")
-- and stamps emailed_at. Email wording NEVER calls the sponsorship a
-- donation — it is a purchase that funded a book (see 04).
-- ---------------------------------------------------------------------------
create or replace function public.run_daily_sponsor_release(p_books jsonb)
returns table (assignment_id uuid, profile_id uuid, email text,
               kind text, book_key text, child_id uuid)
language plpgsql
security definer
set search_path = public
as $$
declare
  cap int;
  fam record;
  cand jsonb;
  target_child uuid;
  unit_row public.sponsor_units%rowtype;
  new_assignment uuid;
  released_today int;
begin
  if coalesce((select (value)::boolean from public.settings
               where key = 'sponsor_release_enabled'), true) = false then
    return;
  end if;

  select coalesce((select (value)::int from public.settings
                   where key = 'sponsor_release_per_family_per_day'), 1)
    into cap;

  -- Serialize release runs: two runners firing at once must not
  -- double-assign a unit or double-release to a family.
  perform pg_advisory_xact_lock(hashtext('bolk_sponsor_release'));

  -- ---- Book lane -------------------------------------------------------
  for fam in
    select sl.profile_id, p.email
    from public.sponsor_list sl
    join public.profiles p on p.id = sl.profile_id
    where sl.status = 'waiting'
    order by sl.joined_at asc
  loop
    select count(*) into released_today
      from public.sponsor_assignments sa
      where sa.profile_id = fam.profile_id
        and sa.kind = 'book'
        and sa.released_on = current_date;
    if released_today >= cap then
      continue;
    end if;

    -- First candidate book this family can still receive: a child in
    -- the book's lane who does not already have that book.
    target_child := null;
    book_key := null;
    for cand in select * from jsonb_array_elements(coalesce(p_books, '[]'::jsonb))
    loop
      select c.id into target_child
        from public.children c
        where c.parent_id = fam.profile_id
          and c.lane = cand->>'lane'
          and not exists (
            select 1 from public.sponsor_assignments sa
            where sa.profile_id = fam.profile_id
              and sa.book_key = cand->>'book_key')
        order by c.created_at
        limit 1;
      if target_child is not null then
        book_key := cand->>'book_key';
        exit;
      end if;
    end loop;
    if target_child is null then
      continue;  -- nothing new for this family today; place in line kept
    end if;

    select * into unit_row
      from public.sponsor_units su
      where su.kind = 'book' and su.status = 'available'
      order by su.created_at
      limit 1
      for update skip locked;
    if not found then
      exit;  -- pool is empty: stop quietly; the meter does not move
    end if;

    update public.sponsor_units
       set status = 'assigned', assigned_at = now()
     where id = unit_row.id;

    insert into public.sponsor_assignments
      (unit_id, profile_id, child_id, kind, book_key, digital_sent_at)
    values
      (unit_row.id, fam.profile_id, target_child, 'book', book_key, now())
    returning id into new_assignment;

    update public.sponsor_list
       set last_release_on = current_date
     where sponsor_list.profile_id = fam.profile_id;

    assignment_id := new_assignment;
    profile_id    := fam.profile_id;
    email         := fam.email;
    kind          := 'book';
    child_id      := target_child;
    return next;
  end loop;

  -- ---- Bar Mitzvah track lane ------------------------------------------
  for fam in
    select sl.profile_id, p.email
    from public.sponsor_list sl
    join public.profiles p on p.id = sl.profile_id
    where sl.status = 'waiting'
    order by sl.joined_at asc
  loop
    select c.id into target_child
      from public.children c
      where c.parent_id = fam.profile_id
        and c.lane = '12+'
        and not exists (
          select 1 from public.sponsor_assignments sa
          where sa.child_id = c.id and sa.kind = 'bar_mitzvah_track')
      order by c.created_at
      limit 1;
    if target_child is null then
      continue;
    end if;

    select * into unit_row
      from public.sponsor_units su
      where su.kind = 'bar_mitzvah_track' and su.status = 'available'
      order by su.created_at
      limit 1
      for update skip locked;
    if not found then
      exit;  -- no funded tracks waiting: lane rests, honestly
    end if;

    update public.sponsor_units
       set status = 'assigned', assigned_at = now()
     where id = unit_row.id;

    insert into public.sponsor_assignments
      (unit_id, profile_id, child_id, kind, book_key, digital_sent_at)
    values
      (unit_row.id, fam.profile_id, target_child, 'bar_mitzvah_track', null, now())
    returning id into new_assignment;

    assignment_id := new_assignment;
    profile_id    := fam.profile_id;
    email         := fam.email;
    kind          := 'bar_mitzvah_track';
    book_key      := null;
    child_id      := target_child;
    return next;
  end loop;

  return;
end;
$$;

-- Exposure: the runner (service_role) ONLY. It returns family emails;
-- it must never be reachable from the public API roles.
revoke execute on function public.run_daily_sponsor_release(jsonb)
  from public, anon, authenticated;
grant  execute on function public.run_daily_sponsor_release(jsonb)
  to service_role;

-- The guard-trigger function follows the base pattern: no execute grant
-- for anyone — triggers fire without one.
revoke execute on function public.protect_sponsor_list_fields()
  from public, anon, authenticated;
