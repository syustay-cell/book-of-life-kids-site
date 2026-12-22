-- ============================================================================
-- Book of Life Kids — Sponsor lane: RLS, grants, guard trigger
-- APPLIED 2026-12-21 (tables, RLS, functions live; meter verified anon-callable, tables 401 to anon). Run AFTER 01-sponsor-tables.sql (and
-- after the base rls-policies.sql, whose helpers — is_owner(),
-- current_user_verified() — these policies use).
--
-- Security posture (same as the base file):
--   * RLS is ENABLED on every new table.
--   * The anon role gets NOTHING on the tables themselves. The only thing
--     a signed-out visitor can ever read is sponsor_meter() (03): three
--     pooled counts, computed inside a SECURITY DEFINER function.
--   * A family can see its OWN list row and its OWN assignments (that is
--     how the account shows "a book is on its way to your family").
--     A family can NEVER see the pool, another family's row, or where
--     anyone else stands in line.
--   * A sponsor can see NOTHING in these tables. Not their units, not
--     counts by row — sponsors get aggregates only, through
--     sponsor_overview() (base file) and sponsor_meter() (03).
--   * sponsor_units and sponsor_assignments have NO client write
--     policies at all. Units are created by the owner or service_role
--     (Stripe webhook); assignments are created ONLY by
--     run_daily_sponsor_release() (03) or the owner/service_role.
--   * The owner role-lock and every base-file guard are untouched.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Guard trigger: the line cannot be re-ordered.
--   * joined_at (the place in line) and profile_id are FROZEN for clients
--     on every update — checked first, before any status logic, mirroring
--     the rabbi_links identity-freeze pattern (base Finding 1).
--   * A family may move its own row waiting <-> paused, or -> left.
--     Nothing may move a row OUT of 'left' except the owner (re-joining
--     is a fresh row after delete, or an owner action — never an edit
--     that quietly restores an old place in line).
--   * last_release_on is written only by the release function /
--     owner / service_role (auth.uid() null contexts bypass, as in the
--     base file).
-- ---------------------------------------------------------------------------
create or replace function public.protect_sponsor_list_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or public.is_owner() then
    return new;
  end if;
  -- Identity freeze FIRST, unconditionally (same lesson as base Finding 1).
  if new.profile_id is distinct from old.profile_id
     or new.joined_at is distinct from old.joined_at then
    raise exception 'list identity fields cannot change';
  end if;
  if new.last_release_on is distinct from old.last_release_on then
    raise exception 'last_release_on is set by the release job only';
  end if;
  if new.status is not distinct from old.status then
    return new;
  end if;
  if old.status in ('waiting','paused') and new.status in ('waiting','paused','left') then
    return new;
  end if;
  raise exception 'invalid list status transition: % -> %', old.status, new.status;
end;
$$;

drop trigger if exists sponsor_list_protect on public.sponsor_list;
create trigger sponsor_list_protect
  before update on public.sponsor_list
  for each row execute function public.protect_sponsor_list_fields();

-- ===========================================================================
-- Enable RLS + grants (authenticated only; anon gets nothing on tables)
-- ===========================================================================
alter table public.sponsor_units       enable row level security;
alter table public.sponsor_list        enable row level security;
alter table public.sponsor_assignments enable row level security;

revoke all on public.sponsor_units, public.sponsor_list,
  public.sponsor_assignments from anon;
grant select, insert, update on public.sponsor_list to authenticated;
grant select on public.sponsor_assignments to authenticated;
grant select on public.sponsor_units to authenticated;
-- Units/assignments write grants exist ONLY so the owner-only policies
-- below can work (the base file's memberships pattern: grant + owner
-- policy). RLS narrows every one of them to the owner; no other
-- authenticated user can write a unit or an assignment through the API.
-- Everyone else's writes arrive as service_role (bypasses RLS) or
-- inside the SECURITY DEFINER release function.
grant insert, update on public.sponsor_units to authenticated;
grant insert, update on public.sponsor_assignments to authenticated;

-- ===========================================================================
-- policies: sponsor_units (owner read only; writes owner/service_role)
-- ===========================================================================
drop policy if exists sponsor_units_select_owner_only on public.sponsor_units;
create policy sponsor_units_select_owner_only on public.sponsor_units
  for select to authenticated
  using (public.is_owner() and public.current_user_verified());

drop policy if exists sponsor_units_write_owner_only on public.sponsor_units;
create policy sponsor_units_write_owner_only on public.sponsor_units
  for all to authenticated
  using (public.is_owner() and public.current_user_verified())
  with check (public.is_owner() and public.current_user_verified());
-- No sponsor-facing policy: a sponsor's own purchases are visible to them
-- as ordinary shop orders/receipts, never as pool rows.

-- ===========================================================================
-- policies: sponsor_list (a family manages its own row; owner sees all)
-- ===========================================================================
drop policy if exists sponsor_list_select_own_or_owner on public.sponsor_list;
create policy sponsor_list_select_own_or_owner on public.sponsor_list
  for select to authenticated
  using ((profile_id = auth.uid() or public.is_owner())
         and public.current_user_verified());

drop policy if exists sponsor_list_insert_own on public.sponsor_list;
create policy sponsor_list_insert_own on public.sponsor_list
  for insert to authenticated
  with check (profile_id = auth.uid()
              and status = 'waiting'
              and public.current_user_verified());
-- A row can only be born 'waiting', at the end of the line (joined_at
-- defaults to now()). Non-members are eligible by design: any verified
-- free account may join — membership status is never checked here.

drop policy if exists sponsor_list_update_own_or_owner on public.sponsor_list;
create policy sponsor_list_update_own_or_owner on public.sponsor_list
  for update to authenticated
  using ((profile_id = auth.uid() or public.is_owner())
         and public.current_user_verified())
  with check ((profile_id = auth.uid() or public.is_owner())
              and public.current_user_verified());
-- (The guard trigger above narrows what may actually change.)

-- No DELETE policy: leaving the list is status -> 'left', so a family's
-- place history and past assignments stay explainable. Hard deletion of
-- a family's data follows the standing data-deletion procedure
-- (reliability D20) via the owner/service_role, not a client delete.

-- ===========================================================================
-- policies: sponsor_assignments (family reads its own; owner reads all;
-- writes: release function / owner / service_role only)
-- ===========================================================================
drop policy if exists sponsor_assignments_select_own_or_owner on public.sponsor_assignments;
create policy sponsor_assignments_select_own_or_owner on public.sponsor_assignments
  for select to authenticated
  using ((profile_id = auth.uid() or public.is_owner())
         and public.current_user_verified());

drop policy if exists sponsor_assignments_write_owner_only on public.sponsor_assignments;
create policy sponsor_assignments_write_owner_only on public.sponsor_assignments
  for all to authenticated
  using (public.is_owner() and public.current_user_verified())
  with check (public.is_owner() and public.current_user_verified());
-- The release function is SECURITY DEFINER (owned by the migration role),
-- so it writes without a client policy — exactly like record_listen()
-- writes listens in the base file.
