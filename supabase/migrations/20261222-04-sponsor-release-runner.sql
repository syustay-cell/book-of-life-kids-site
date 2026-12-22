-- ============================================================================
-- Sponsor release runner, database half (2026-12-22), corrected.
--
-- Serg's rule: empty pool = no release, the meter does not move.
--
-- Books are released ONLY from settings.sponsor_release_candidates, a list a
-- person has confirmed: [{"book_key":"vayechi-5-12","lane":"5-12"}, ...].
-- Nothing is derived from a Parsha name, because a release spends a sponsor's
-- unit for good and the database cannot tell whether a derived book exists.
-- No list = no book release. Bar Mitzvah tracks do not need the list.
--
-- One run per New York day. The run is recorded in the same transaction as
-- the releases, so a failed run leaves no trace and the next hourly tick
-- retries it, until noon. Errors show in cron.job_run_details.
--
-- The email step (separate build) reads sponsor_assignments where emailed_at
-- is null, joined to profiles for the address.
-- ============================================================================

create table if not exists public.sponsor_release_runs (
  run_date date primary key,          -- the New York date
  ran_at   timestamptz not null default now(),
  released int not null
);
alter table public.sponsor_release_runs enable row level security;
revoke all on public.sponsor_release_runs from public, anon, authenticated;
grant select on public.sponsor_release_runs to service_role;

-- Unchanged from 20261220-03 except "not c.is_parent" (twice): every account
-- has a parent row in lane 5-12, which must never receive a child's book.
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
          and not c.is_parent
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
        and not c.is_parent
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

revoke execute on function public.run_daily_sponsor_release(jsonb)
  from public, anon, authenticated;
grant  execute on function public.run_daily_sponsor_release(jsonb)
  to service_role;

create or replace function public.run_sponsor_release_daily()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  ny timestamp := now() at time zone 'America/New_York';
  books jsonb;
  n int;
begin
  if extract(hour from ny) not between 8 and 11 then
    return;
  end if;

  perform pg_advisory_xact_lock(hashtext('bolk_sponsor_release'));
  if exists (select 1 from public.sponsor_release_runs where run_date = ny::date) then
    return;
  end if;

  select value into books from public.settings
   where key = 'sponsor_release_candidates';
  books := coalesce(books, '[]'::jsonb);
  if jsonb_typeof(books) <> 'array' then
    raise exception 'sponsor_release_candidates must be a list';
  end if;
  if exists (
    select 1 from jsonb_array_elements(books) e
     where coalesce(e->>'book_key', '') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
        or coalesce(e->>'lane', '') not in ('0-5', '5-12', '12+')
  ) then
    raise exception 'sponsor_release_candidates has a bad book_key or lane';
  end if;

  select count(*) into n from public.run_daily_sponsor_release(books);
  insert into public.sponsor_release_runs (run_date, released) values (ny::date, n);
end;
$$;

revoke execute on function public.run_sponsor_release_daily()
  from public, anon, authenticated;
grant  execute on function public.run_sponsor_release_daily() to service_role;

create extension if not exists pg_cron;

-- Scheduling under an existing name replaces that job.
select cron.schedule(
  'bolk-sponsor-release-daily',
  '0 * * * *',
  'select public.run_sponsor_release_daily()'
);
