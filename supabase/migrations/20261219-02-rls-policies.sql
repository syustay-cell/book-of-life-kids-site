-- ============================================================================
-- Book of Life Kids — Row Level Security, guard triggers, and RPC functions
-- DRAFT — built 2026-12-19, NOT applied. Run AFTER schema.sql.
--
-- Security posture:
--   * RLS is ENABLED on every table. There are NO policies for the anon role
--     anywhere: a signed-out visitor can read/write NOTHING in the database.
--   * Table privileges are granted to `authenticated` only; RLS then narrows
--     each signed-in user to their own rows (owner excepted, by design).
--   * Privileged columns (profiles.role, profiles.card_state='exempt',
--     profiles.email) are guarded by a trigger, because an UPDATE policy
--     alone cannot protect individual columns.
--   * Counters (listens, token_balances) and memberships have NO client
--     write policies at all. They change only through the SECURITY DEFINER
--     functions at the bottom of this file, which enforce the rules
--     server-side — the site JavaScript can be bypassed, these cannot.
--   * Email verification is enforced HERE, in the database — not only by
--     the dashboard "Confirm email" toggle and not only by the site
--     panel. Every data policy and every RPC checks
--     current_user_verified(), so a session issued to an unconfirmed
--     user by ANY path (e.g. a password-recovery link) receives NO data
--     access until auth.users.email_confirmed_at is set. Owner included.
--     (Independent security check, Finding 2.)
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Helper functions (caller's own identity only — safe to expose)
-- ---------------------------------------------------------------------------
create or replace function public.current_profile_role()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select role = 'owner' from public.profiles where id = auth.uid()), false)
$$;

-- Is the CALLER's email verified? Reads auth.users directly (SECURITY
-- DEFINER), so the answer never depends on how the session was issued.
-- This is the database half of the verification gate (Finding 2): the
-- dashboard toggle decides whether a session is issued at all; this
-- helper decides whether a session — any session — may touch data.
create or replace function public.current_user_verified()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select email_confirmed_at is not null
       from auth.users where id = auth.uid()),
    false)
$$;

-- Does the given profile hold the rabbi role? SECURITY DEFINER so policy
-- checks can ask about ANOTHER user's role without that user's profiles
-- row being visible under profiles RLS. (Finding 3: the rabbi_links
-- INSERT policy previously ran this as a plain subquery against
-- public.profiles, which profiles RLS filtered to the caller's own row —
-- the EXISTS was always false and parent invites could never succeed.)
create or replace function public.is_rabbi(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select role = 'rabbi' from public.profiles where id = target), false)
$$;

-- ---------------------------------------------------------------------------
-- Profile creation + email mirror (auth.users is the source of truth)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, new.email, 'member')
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.sync_profile_email()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.profiles set email = new.email where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function public.sync_profile_email();

-- ---------------------------------------------------------------------------
-- Guard trigger: privileged profile fields
--   * role: changeable only by the owner, or by a no-auth.uid() context
--     (SQL editor / service_role — i.e. Serg himself seeding the owner).
--   * card_state='exempt': only on a row whose role is 'owner'.
--   * email: clients can never edit the mirror directly.
-- ---------------------------------------------------------------------------
create or replace function public.protect_profile_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is not null and not public.is_owner() then
    if new.role is distinct from old.role then
      raise exception 'role can only be changed by the owner';
    end if;
    if new.email is distinct from old.email then
      raise exception 'email is managed by sign-in, not editable here';
    end if;
  end if;
  if new.card_state = 'exempt' and new.role <> 'owner' then
    raise exception 'card_state exempt is reserved for the owner';
  end if;
  return new;
end;
$$;

create trigger profiles_protect_privileged
  before update on public.profiles
  for each row execute function public.protect_profile_privileged_fields();

-- ---------------------------------------------------------------------------
-- Guard trigger: rabbi_links status transitions
--   identity fields (child_id, rabbi_profile_id, invited_by): FROZEN for
--     clients on EVERY update — checked first, before any status logic,
--     including updates that leave status unchanged. A legitimate
--     re-link is delete + a fresh invitation, never an edit.
--   invited -> accepted/declined : only the named rabbi
--   * -> revoked                 : the child's parent or the named rabbi
--   owner / SQL-editor context (auth.uid() null) bypasses, as everywhere.
-- ---------------------------------------------------------------------------
create or replace function public.protect_rabbi_link_transitions()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  child_parent uuid;
begin
  if auth.uid() is null or public.is_owner() then
    return new;
  end if;
  -- Identity freeze FIRST, unconditionally (Finding 1, CRITICAL): this
  -- check previously sat AFTER the status-unchanged return below, so an
  -- UPDATE that left status untouched skipped it entirely — an accepted
  -- link could be re-pointed at a different child (by the rabbi) or a
  -- different rabbi (by the parent) while keeping status='accepted',
  -- transferring access a family never granted.
  if new.child_id is distinct from old.child_id
     or new.rabbi_profile_id is distinct from old.rabbi_profile_id
     or new.invited_by is distinct from old.invited_by then
    raise exception 'link identity fields cannot change';
  end if;
  if new.status is not distinct from old.status then
    return new;
  end if;
  select parent_id into child_parent from public.children where id = old.child_id;
  if old.status = 'invited' and new.status in ('accepted','declined') then
    if auth.uid() <> old.rabbi_profile_id then
      raise exception 'only the invited rabbi can respond to an invitation';
    end if;
    new.responded_at = now();
  elsif new.status = 'revoked' then
    if auth.uid() not in (child_parent, old.rabbi_profile_id) then
      raise exception 'only the family or the rabbi can revoke a link';
    end if;
  else
    raise exception 'invalid link status transition: % -> %', old.status, new.status;
  end if;
  return new;
end;
$$;

create trigger rabbi_links_protect_transitions
  before update on public.rabbi_links
  for each row execute function public.protect_rabbi_link_transitions();

-- ===========================================================================
-- Enable RLS everywhere + grants (authenticated only; anon gets nothing)
-- ===========================================================================
alter table public.profiles      enable row level security;
alter table public.children      enable row level security;
alter table public.memberships   enable row level security;
alter table public.listens       enable row level security;
alter table public.token_balances enable row level security;
alter table public.rabbi_links   enable row level security;
alter table public.settings      enable row level security;

revoke all on public.profiles, public.children, public.memberships,
  public.listens, public.token_balances, public.rabbi_links, public.settings
  from anon;
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.children to authenticated;
grant select on public.memberships to authenticated;
grant select on public.listens to authenticated;
grant select on public.token_balances to authenticated;
grant select, insert, update, delete on public.rabbi_links to authenticated;
grant select on public.settings to authenticated;
-- owner writes to memberships/settings happen through the policies below
-- (owner still acts as `authenticated`; service_role bypasses RLS entirely).
grant insert, update on public.memberships to authenticated;
grant insert, update, delete on public.settings to authenticated;

-- ===========================================================================
-- policies: profiles
-- ===========================================================================
create policy profiles_select_own_or_owner on public.profiles
  for select to authenticated
  using ((id = auth.uid() or public.is_owner()) and public.current_user_verified());

create policy profiles_update_own_or_owner on public.profiles
  for update to authenticated
  using ((id = auth.uid() or public.is_owner()) and public.current_user_verified())
  with check ((id = auth.uid() or public.is_owner()) and public.current_user_verified());
-- No INSERT policy: rows are created only by handle_new_user().
-- No DELETE policy: accounts are never hard-deleted by clients.

-- ===========================================================================
-- policies: children
-- ===========================================================================
create policy children_select_parent_owner_or_linked_rabbi on public.children
  for select to authenticated
  using (
    public.current_user_verified()
    and (
      parent_id = auth.uid()
      or public.is_owner()
      or exists (
        select 1 from public.rabbi_links rl
        where rl.child_id = children.id
          and rl.rabbi_profile_id = auth.uid()
          and rl.status = 'accepted'
      )
    )
  );

create policy children_insert_own on public.children
  for insert to authenticated
  with check (parent_id = auth.uid() and public.current_user_verified());

create policy children_update_own_or_owner on public.children
  for update to authenticated
  using ((parent_id = auth.uid() or public.is_owner()) and public.current_user_verified())
  with check ((parent_id = auth.uid() or public.is_owner()) and public.current_user_verified());

create policy children_delete_own_or_owner on public.children
  for delete to authenticated
  using ((parent_id = auth.uid() or public.is_owner()) and public.current_user_verified());

-- ===========================================================================
-- policies: memberships (read own; write owner only)
-- ===========================================================================
create policy memberships_select_own_or_owner on public.memberships
  for select to authenticated
  using ((profile_id = auth.uid() or public.is_owner()) and public.current_user_verified());

create policy memberships_insert_owner_only on public.memberships
  for insert to authenticated
  with check (public.is_owner() and public.current_user_verified());

create policy memberships_update_owner_only on public.memberships
  for update to authenticated
  using (public.is_owner() and public.current_user_verified())
  with check (public.is_owner() and public.current_user_verified());

-- ===========================================================================
-- policies: listens + token_balances (read own; NO client writes — RPC only)
-- ===========================================================================
create policy listens_select_own_or_owner on public.listens
  for select to authenticated
  using ((profile_id = auth.uid() or public.is_owner()) and public.current_user_verified());

create policy token_balances_select_own_or_owner on public.token_balances
  for select to authenticated
  using ((profile_id = auth.uid() or public.is_owner()) and public.current_user_verified());

-- ===========================================================================
-- policies: rabbi_links
-- ===========================================================================
-- NOTE: invited_by is always the child's parent (enforced at insert), so
-- "invited_by = auth.uid()" IS the parent's access path. This policy must
-- NOT reference public.children: the children SELECT policy already
-- references rabbi_links, and a mutual reference makes Postgres abort
-- with "infinite recursion detected in policy". (Found in self-review.)
create policy rabbi_links_select_parties_or_owner on public.rabbi_links
  for select to authenticated
  using (
    public.current_user_verified()
    and (
      rabbi_profile_id = auth.uid()
      or invited_by = auth.uid()
      or public.is_owner()
    )
  );

-- A link may be created by the child's parent (inviting a rabbi) or by the
-- owner (operator linking). The target must actually hold the rabbi role.
-- NOTE: there is deliberately NO "look up a user by email" function —
-- parents learn the rabbi's account out of band, or the owner links them;
-- an email directory would let anyone enumerate accounts.
create policy rabbi_links_insert_parent_or_owner on public.rabbi_links
  for insert to authenticated
  with check (
    invited_by = auth.uid()
    -- A new link can only ever be born 'invited': the rabbi's acceptance
    -- can never be pre-marked by the inviter. (Independent re-check,
    -- observation O-1; one-line hardening applied at apply time.)
    and status = 'invited'
    and public.current_user_verified()
    and (
      public.is_owner()
      or exists (
        select 1 from public.children c
        where c.id = rabbi_links.child_id and c.parent_id = auth.uid()
      )
    )
    -- The rabbi-role check goes through the SECURITY DEFINER helper
    -- is_rabbi(): a plain subquery against public.profiles here is
    -- filtered by profiles RLS (a parent sees only their own row), so
    -- the rabbi's row was invisible and EVERY parent invite was denied.
    -- (Independent security check, Finding 3.)
    and public.is_rabbi(rabbi_links.rabbi_profile_id)
  );

create policy rabbi_links_update_parties_or_owner on public.rabbi_links
  for update to authenticated
  using (
    public.current_user_verified()
    and (
      rabbi_profile_id = auth.uid()
      or invited_by = auth.uid()
      or public.is_owner()
    )
  )
  with check (
    public.current_user_verified()
    and (
      rabbi_profile_id = auth.uid()
      or invited_by = auth.uid()
      or public.is_owner()
    )
  );
-- (The transition trigger above narrows what each party may actually change.)

-- A link row may be DELETED only by one of its own parties (or the
-- owner). Delete + a fresh invitation is the only legitimate way to
-- re-link a child to a different rabbi — identity fields on an existing
-- row can never be edited (see the transition trigger, Finding 1).
create policy rabbi_links_delete_parties_or_owner on public.rabbi_links
  for delete to authenticated
  using (
    public.current_user_verified()
    and (
      rabbi_profile_id = auth.uid()
      or invited_by = auth.uid()
      or public.is_owner()
    )
  );

-- ===========================================================================
-- policies: settings (read: any signed-in, email-verified user; write: owner only)
-- ===========================================================================
create policy settings_select_authenticated on public.settings
  for select to authenticated
  using (public.current_user_verified());

create policy settings_write_owner_only on public.settings
  for all to authenticated
  using (public.is_owner() and public.current_user_verified())
  with check (public.is_owner() and public.current_user_verified());

-- ===========================================================================
-- RPC: record_listen() — the ONLY way a listen is counted.
-- Members (active membership) listen unlimited. Free accounts are capped at
-- settings.free_listens_per_week per week; the cap is enforced HERE, in the
-- database — never in page JavaScript.
-- Returns: { allowed, member, used, limit }  (limit is null for members)
-- ===========================================================================
create or replace function public.record_listen()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  wk  date := date_trunc('week', current_date)::date;
  lim int;
  is_member boolean;
  used int;
begin
  if uid is null then
    raise exception 'sign-in required';
  end if;
  if not public.current_user_verified() then
    raise exception 'email verification required';
  end if;

  -- A membership counts only while its paid period is actually running:
  -- status = 'active' alone is not enough. If the Stripe webhook that
  -- flips status is delayed or missing, an expired membership must stop
  -- granting member benefits on its own. (Finding 5.)
  select exists (
    select 1 from public.memberships m
    where m.profile_id = uid and m.status = 'active'
      and (m.current_period_end is null or m.current_period_end > now())
  ) into is_member;

  -- The owner is never capped (owner account rule, Serg: syustay is THE
  -- owner account, permanently, in every layer — the owner has no limits).
  -- Added 2026-12-20, parked account-wiring session: without this clause
  -- the owner, who holds no membership row, was treated as a free account.
  if not is_member then
    select (role = 'owner') from public.profiles where id = uid into is_member;
    is_member := coalesce(is_member, false);
  end if;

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

  -- Lock the counter row so two listens racing in the same moment cannot
  -- both pass the cap check (found in self-review).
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

-- ===========================================================================
-- RPC: grant_monthly_tokens() — idempotent monthly grant for members.
-- Safe for a user to call for THEMSELVES any time: it grants at most once
-- per month, only with an active membership, exactly the settings amount.
-- ===========================================================================
create or replace function public.grant_monthly_tokens()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  per date := date_trunc('month', current_date)::date;
  amt int;
  bal int;
begin
  if uid is null then
    raise exception 'sign-in required';
  end if;
  if not public.current_user_verified() then
    raise exception 'email verification required';
  end if;
  -- Same expiry rule as record_listen(): 'active' status with a
  -- current_period_end in the past is NOT a membership. (Finding 5.)
  if not exists (
    select 1 from public.memberships m
    where m.profile_id = uid and m.status = 'active'
      and (m.current_period_end is null or m.current_period_end > now())
  ) then
    return jsonb_build_object('granted', false, 'reason', 'not_a_member');
  end if;

  select coalesce((select (value)::int from public.settings
                   where key = 'member_tokens_monthly'), 100) into amt;

  insert into public.token_balances (profile_id, period_start, balance, granted)
  values (uid, per, amt, amt)
  on conflict (profile_id, period_start) do nothing;

  select balance into bal from public.token_balances
    where profile_id = uid and period_start = per;
  return jsonb_build_object('granted', true, 'balance', bal);
end;
$$;

-- ===========================================================================
-- RPC: spend_tokens(n) — the ONLY way tokens are spent. Balance can never
-- go below zero and can never be set directly by a client.
-- ===========================================================================
create or replace function public.spend_tokens(n int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  per date := date_trunc('month', current_date)::date;
  bal int;
begin
  if uid is null then
    raise exception 'sign-in required';
  end if;
  if not public.current_user_verified() then
    raise exception 'email verification required';
  end if;
  if n is null or n <= 0 then
    raise exception 'spend amount must be positive';
  end if;

  perform public.grant_monthly_tokens();

  select balance into bal from public.token_balances
    where profile_id = uid and period_start = per
    for update;

  if bal is null or bal < n then
    return jsonb_build_object('spent', false, 'balance', coalesce(bal, 0));
  end if;

  update public.token_balances set balance = balance - n
    where profile_id = uid and period_start = per
    returning balance into bal;
  return jsonb_build_object('spent', true, 'balance', bal);
end;
$$;

-- ===========================================================================
-- RPC: sponsor_overview() — aggregates ONLY. A sponsor (or the owner) gets
-- platform totals and the size of the sponsored cohort. EVERY count is
-- SUPPRESSED (value null, suppressed true) while it is smaller than the
-- suppression minimum, so a count can never point at one family — that
-- includes the platform totals: early on, an exact total describes a very
-- small population, and total minus sponsored would derive the rest.
-- The minimum is settings.sponsor_cohort_minimum (default 10) but NEVER
-- below a hard floor of 5, whatever the settings value says — a settings
-- value of 0 or 1 must not silently switch suppression off. (Finding 7.)
-- No names, no emails, no rows — ever.
-- ===========================================================================
create or replace function public.sponsor_overview()
returns table (metric text, value bigint, suppressed boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  cohort_min int;
  effective_min int;
  sponsored_count bigint;
  total bigint;
begin
  if not public.current_user_verified() then
    raise exception 'email verification required';
  end if;
  -- NULL-safe role check (Finding 4): if the caller has no profile row,
  -- current_profile_role() returns NULL, "NULL not in (...)" is NULL, and
  -- PL/pgSQL treats a NULL IF condition as false — the exception would
  -- never fire and the aggregates would leak to a role-less caller.
  if coalesce(public.current_profile_role(), '') not in ('sponsor','owner') then
    raise exception 'sponsors only';
  end if;

  select coalesce((select (value)::int from public.settings
                   where key = 'sponsor_cohort_minimum'), 10) into cohort_min;
  effective_min := greatest(cohort_min, 5);

  select count(*) into sponsored_count from public.memberships
    where status = 'active' and funded_by = 'sponsor_pool';

  metric := 'memberships_active_total';
  select count(*) into total from public.memberships where status = 'active';
  if total >= effective_min then
    value := total; suppressed := false;
  else
    value := null; suppressed := true;
  end if;
  return next;

  metric := 'families_sponsored';
  if sponsored_count >= effective_min then
    value := sponsored_count; suppressed := false;
  else
    value := null; suppressed := true;
  end if;
  return next;

  metric := 'children_learning_total';
  select count(*) into total from public.children;
  if total >= effective_min then
    value := total; suppressed := false;
  else
    value := null; suppressed := true;
  end if;
  return next;

  return;
end;
$$;

-- Function exposure: signed-in users only, never anon. (Finding 6:
-- Postgres grants EXECUTE to PUBLIC by default, so every function must
-- be revoked explicitly — the four RPCs alone are not enough.)
--   * The four RPCs: callable by authenticated; each enforces its own
--     rules (sign-in, verification, caps, roles) internally.
--   * The policy helpers (is_owner, current_profile_role,
--     current_user_verified, is_rabbi): callable by authenticated,
--     because RLS policies invoke them in the caller's context.
--   * The trigger functions: NO execute grant for anyone — triggers
--     fire without one, and nobody should reach them through the API.
revoke execute on function public.record_listen()        from public, anon;
revoke execute on function public.grant_monthly_tokens() from public, anon;
revoke execute on function public.spend_tokens(int)      from public, anon;
revoke execute on function public.sponsor_overview()     from public, anon;
grant  execute on function public.record_listen()        to authenticated;
grant  execute on function public.grant_monthly_tokens() to authenticated;
grant  execute on function public.spend_tokens(int)      to authenticated;
grant  execute on function public.sponsor_overview()     to authenticated;

revoke execute on function public.is_owner()              from public, anon;
revoke execute on function public.current_profile_role()  from public, anon;
revoke execute on function public.current_user_verified() from public, anon;
revoke execute on function public.is_rabbi(uuid)          from public, anon;
grant  execute on function public.is_owner()              to authenticated;
grant  execute on function public.current_profile_role()  to authenticated;
grant  execute on function public.current_user_verified() to authenticated;
grant  execute on function public.is_rabbi(uuid)          to authenticated;

revoke execute on function public.handle_new_user()                   from public, anon, authenticated;
revoke execute on function public.sync_profile_email()                from public, anon, authenticated;
revoke execute on function public.protect_profile_privileged_fields() from public, anon, authenticated;
revoke execute on function public.protect_rabbi_link_transitions()    from public, anon, authenticated;
revoke execute on function public.touch_updated_at()                  from public, anon, authenticated;
