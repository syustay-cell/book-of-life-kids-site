-- ============================================================================
-- 20261223-03 — Restorable child removal + paid books are never lost
-- ============================================================================
-- Account-plan finding (Claude, 2026-12-23): the old remove-child flow did
--   delete from child_links where child_id = ...;
--   delete from children    where id = ...;
-- and personalized_books.child_id was `on delete cascade`, so removing a
-- child ERASED that child's released paid books from the family's account.
--
-- This migration makes removal a 30-day soft removal and makes paid books
-- structurally independent from the child row:
--   1. children.removed_at — NULL = active; set = removed, restorable for
--      30 days with one tap (restore_child). A 31st-day purge function is
--      provided for the scheduled runner; even then the books are kept.
--   2. personalized_books.child_id becomes nullable and its foreign key
--      changes from ON DELETE CASCADE to ON DELETE SET NULL — deleting a
--      child row can NEVER delete or orphan a book. Books stay in Your
--      Books (they belong to profile_id; child_name is a snapshot).
--   3. remove_child() / restore_child() — SECURITY DEFINER RPCs, parent only.
--      Clients can no longer hard-delete a child (delete policy dropped).
--   4. Golden Key entry points refuse a removed child (kid_enter,
--      kid_status, _kid_check); restoring the child makes the same key work
--      again — nothing was destroyed.
--   5. Removed children stay visible to their own parent (for the Restore
--      row), hidden from rabbis/other readers.
--
-- Status: CANDIDATE — must be applied live BEFORE the UI that calls
-- remove_child/restore_child ships. Not applied by the build agent (no
-- database credentials in this chat).
-- ============================================================================

-- 1. Soft-removal marker -----------------------------------------------------
alter table public.children
  add column if not exists removed_at timestamptz;

comment on column public.children.removed_at is
  'When the parent removed this child. NULL = active. Kept for 30 days and restorable with one tap (restore_child); paid books are never deleted with the child.';

create index if not exists children_removed_idx
  on public.children (parent_id, removed_at)
  where removed_at is not null;

-- 2. Paid books never cascade -------------------------------------------------
alter table public.personalized_books
  alter column child_id drop not null;

do $$
declare c record;
begin
  for c in
    select con.conname
      from pg_constraint con
      join pg_attribute att
        on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
     where con.conrelid = 'public.personalized_books'::regclass
       and con.contype = 'f'
       and con.confrelid = 'public.children'::regclass
       and att.attname = 'child_id'
  loop
    execute format('alter table public.personalized_books drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.personalized_books
  add constraint personalized_books_child_id_fkey
  foreign key (child_id) references public.children (id) on delete set null;

comment on column public.personalized_books.child_id is
  'The child this book was made for. Nullable + ON DELETE SET NULL: a book is paid-for family property and is never deleted or lost when a child row is removed or purged. child_name keeps the name as generated.';

-- 3. RPCs: remove + restore ---------------------------------------------------
create or replace function public.remove_child(p_child uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare c public.children;
begin
  if auth.uid() is null or not public.current_user_verified() then
    raise exception 'not signed in';
  end if;
  select * into c from public.children where id = p_child for update;
  if not found then
    raise exception 'child not found';
  end if;
  if c.parent_id <> auth.uid() then
    raise exception 'not your child';
  end if;
  if c.is_parent then
    raise exception 'cannot remove the parent profile';
  end if;
  if c.removed_at is not null then
    return jsonb_build_object('removed', true, 'already_removed', true,
      'child_id', c.id, 'removed_at', c.removed_at,
      'restore_until', c.removed_at + interval '30 days');
  end if;
  update public.children set removed_at = now() where id = p_child
   returning * into c;
  return jsonb_build_object('removed', true, 'child_id', c.id,
    'removed_at', c.removed_at,
    'restore_until', c.removed_at + interval '30 days');
end;
$$;

comment on function public.remove_child(uuid) is
  'Soft-removes the caller''s own child: sets children.removed_at = now(), keeps the record for 30 days, pauses the Golden Key, and leaves every paid book in Your Books. Restorable with restore_child().';

revoke execute on function public.remove_child(uuid) from public, anon;
grant execute on function public.remove_child(uuid) to authenticated;

create or replace function public.restore_child(p_child uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare c public.children;
begin
  if auth.uid() is null or not public.current_user_verified() then
    raise exception 'not signed in';
  end if;
  select * into c from public.children where id = p_child for update;
  if not found then
    return jsonb_build_object('restored', false, 'reason', 'not_found');
  end if;
  if c.parent_id <> auth.uid() then
    raise exception 'not your child';
  end if;
  if c.removed_at is null then
    return jsonb_build_object('restored', true, 'already_active', true,
      'child_id', c.id);
  end if;
  if c.removed_at < now() - interval '30 days' then
    return jsonb_build_object('restored', false, 'reason', 'window_expired');
  end if;
  update public.children set removed_at = null where id = p_child
   returning * into c;
  return jsonb_build_object('restored', true, 'child_id', c.id);
end;
$$;

comment on function public.restore_child(uuid) is
  'Restores the caller''s own child within 30 days of removal (clears children.removed_at). The same Golden Key works again; progress and every paid book were never destroyed.';

revoke execute on function public.restore_child(uuid) from public, anon;
grant execute on function public.restore_child(uuid) to authenticated;

-- Purge after the 30-day window (service_role / scheduled job only).
-- Books survive this hard delete: personalized_books.child_id is SET NULL.
-- A child is kept longer while a paid book is still being made (its result
-- is saved by child id), or while a monthly box was made in the last 40 days:
-- a renewal that names a missing child fails for the WHOLE family's order.
-- The child's learning and game records go too, unless another child row of
-- the family has the same name and birth date (removed, then added again).
create or replace function public.purge_removed_children()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.children;
  k text;
  n int := 0;
begin
  for c in
    select ch.* from public.children ch
     where ch.removed_at is not null
       and not ch.is_parent
       and ch.removed_at < now() - interval '30 days'
       and not exists (
         select 1 from public.personalized_books b
          where b.child_id = ch.id
            and (b.status in ('generating','held_for_review')
                 or b.created_at > now() - interval '40 days'))
     for update
  loop
    k := public._kid_child_key(c);
    if not exists (select 1 from public.children o
                    where o.parent_id = c.parent_id and o.id <> c.id
                      and public._kid_child_key(o) = k) then
      delete from public.classroom_progress where profile_id = c.parent_id and child_key = k;
      delete from public.game_scores        where profile_id = c.parent_id and child_key = k;
      delete from public.score_cards        where profile_id = c.parent_id and child_key = k;
      delete from public.game_star_events   where profile_id = c.parent_id and child_key = k;
    end if;
    delete from public.children where id = c.id;
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke execute on function public.purge_removed_children() from public, anon, authenticated;
grant execute on function public.purge_removed_children() to service_role;

-- Clients use remove_child(); no plain delete path remains.
drop policy if exists children_delete_own_or_owner on public.children;

-- 4. Golden Key refuses a removed child; restoring makes it work again --------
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
     and exists (select 1 from public.children c
                  where c.id = child_links.child_id
                    and c.removed_at is null)
   limit 1;
  return l;
end;
$$;

-- kid_enter is kept as the CURRENT version (20261221-05 pin-hash-stabilize,
-- canonical PIN = md5(child_id:pin)) and only gains the removed_at guard.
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
  select * into c from public.children where id = l.child_id;
  if c.removed_at is not null then return jsonb_build_object('status', 'revoked'); end if;
  if l.locked_until is not null and l.locked_until > now() then
    return jsonb_build_object('status', 'locked');
  end if;
  if p_pin is null or p_pin !~ '^\d{4}$' then
    return jsonb_build_object('status', 'badpin');
  end if;

  if l.pin_hash is null then
    -- First open = claim: she sets her own PIN (canonical formula).
    update public.child_links
       set pin_hash = md5(l.child_id::text || ':' || p_pin),
           attempts = 0, last_used_at = now()
     where id = l.id;
    l.pin_hash := 'set';
  elsif l.pin_hash = md5(l.child_id::text || ':' || p_pin) then
    null; -- canonical match
  elsif l.pin_hash = md5(l.token_hash || ':' || p_pin || ':' || l.id::text) then
    -- Legacy match (hash bound to the old token): heal it forward.
    update public.child_links
       set pin_hash = md5(l.child_id::text || ':' || p_pin)
     where id = l.id;
  else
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
  return jsonb_build_object('status', 'ok')
         || public._kid_grant_payload(l, c, g);
end;
$$;

create or replace function public.kid_status(p_token text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare l public.child_links; c public.children;
begin
  select * into l from public.child_links
   where token_hash = md5(coalesce(p_token, '')) limit 1;
  if not found then return jsonb_build_object('status', 'notfound'); end if;
  if l.revoked then return jsonb_build_object('status', 'revoked'); end if;
  select * into c from public.children where id = l.child_id;
  if c.removed_at is not null then return jsonb_build_object('status', 'revoked'); end if;
  if l.locked_until is not null and l.locked_until > now() then
    return jsonb_build_object('status', 'locked');
  end if;
  if l.pin_hash is null then return jsonb_build_object('status', 'unclaimed'); end if;
  return jsonb_build_object('status', 'ready');
end;
$$;

-- Named here too, so a database that did not have one of these functions yet
-- gets it with the right access, not with whatever the defaults are.
revoke execute on function public._kid_check(text, text)
  from public, anon, authenticated;
grant execute on function public.kid_enter(text, text) to anon, authenticated;
grant execute on function public.kid_status(text)      to anon, authenticated;

-- 5. Removed children: visible to their own parent/owner, hidden from rabbis -
drop policy if exists children_select_parent_owner_or_linked_rabbi on public.children;
create policy children_select_parent_owner_or_linked_rabbi on public.children
  for select to authenticated
  using (
    public.current_user_verified()
    and (
      parent_id = auth.uid()
      or public.is_owner()
      or (
        removed_at is null
        and exists (
          select 1 from public.rabbi_links rl
          where rl.child_id = children.id
            and rl.rabbi_profile_id = auth.uid()
            and rl.status = 'accepted'
        )
      )
    )
  );

-- 6. A sponsored book or track never goes to a removed child -----------------
-- Same function as 20261222-04-sponsor-release-runner.sql; the only change is
-- "c.removed_at is null" in both child lookups.
-- Dropped first: a live copy with another return type cannot be replaced in
-- place. The daily job calls it by name, so nothing else has to change.
drop function if exists public.run_daily_sponsor_release(jsonb);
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
          and c.removed_at is null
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
        and c.removed_at is null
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

-- 7. Nothing else runs the purge, so schedule it (daily, 08:20 UTC).
--    Scheduling under an existing name replaces that job.
create extension if not exists pg_cron;
select cron.schedule(
  'bolk-purge-removed-children',
  '20 8 * * *',
  'select public.purge_removed_children()'
);
