-- ============================================================================
-- FREE DIGITAL ACCESS (2026-12-23). Serg gives Member-level digital access to
-- a family with a link, and switches it off or on. No payment is involved.
-- Run AFTER 20261223-01-webhook-followups.sql. It does not depend on
-- 20261223-03 (child removal, PR 8): either order works. Safe to re-run.
--
-- The laws this file keeps:
--   * A grant is its own record. Nothing here writes to memberships, so every
--     count of paying members stays a count of paying members.
--   * Digital only. Boxes and books are made from paid Stripe orders; nothing
--     that makes or ships a book reads this table. Full books stay Plus.
--   * One link opens one account, once. A used link is dead for anyone else.
--   * Only the owner's own signed-in account can create, renew, or switch.
--   * When a family with a grant starts its own plan, the grant ends. It does
--     not come back by itself; only the owner can switch it on again.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. The records
-- ----------------------------------------------------------------------------
create table if not exists public.digital_grants (
  id              uuid primary key default gen_random_uuid(),
  label           text not null check (length(btrim(label)) between 1 and 60),
  for_email       text check (for_email = lower(btrim(for_email))),
  state           text not null default 'offered'
                  check (state in ('offered','active','off','paid')),
  token_hash      text not null unique,
  link_expires_at timestamptz not null default now() + interval '14 days',
  profile_id      uuid references public.profiles (id) on delete cascade,
  claimed_at      timestamptz,
  created_by      uuid not null references public.profiles (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint digital_grants_claimed_has_profile check (
    (state = 'offered' and profile_id is null)
    or (state in ('active','paid') and profile_id is not null)
    or state = 'off')
);
create unique index if not exists digital_grants_one_active_per_profile
  on public.digital_grants (profile_id) where state = 'active';
create index if not exists digital_grants_profile_idx
  on public.digital_grants (profile_id);
comment on table public.digital_grants is
  'Free Member-level digital access given by the owner. NOT a membership and never counted as one. offered = link sent, not used; active = on; off = switched off by the owner; paid = ended because the family started its own plan.';

-- What happened, in order, and whose signed-in account did it. Written only by
-- the trigger below. actor is null when the change did not come from a
-- signed-in account (the webhook, or someone editing the table by hand).
create table if not exists public.digital_grant_events (
  id       bigint generated always as identity primary key,
  grant_id uuid not null references public.digital_grants (id) on delete cascade,
  event    text not null check (event in
             ('created','new_link','claimed','switched_off','switched_on','ended_paid')),
  actor    uuid,
  at       timestamptz not null default clock_timestamp()
);
create index if not exists digital_grant_events_grant_idx
  on public.digital_grant_events (grant_id, id);

-- No policies and no client grants: the browser reaches these tables only
-- through the functions below. The server key may read them, not write them.
alter table public.digital_grants       enable row level security;
alter table public.digital_grant_events enable row level security;
revoke all on public.digital_grants, public.digital_grant_events
  from public, anon, authenticated, service_role;
grant select on public.digital_grants, public.digital_grant_events
  to service_role;

create or replace function public._digital_grant_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.created_by is distinct from old.created_by
     or (old.profile_id is not null
         and new.profile_id is distinct from old.profile_id) then
    raise exception 'a grant cannot change who made it or who holds it';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public._digital_grant_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare ev text;
begin
  if tg_op = 'INSERT' then
    ev := 'created';
  elsif new.token_hash is distinct from old.token_hash then
    ev := 'new_link';
  elsif new.state is distinct from old.state then
    ev := case when new.state = 'active' and old.state = 'offered' then 'claimed'
               when new.state = 'active' then 'switched_on'
               when new.state = 'paid'   then 'ended_paid'
               else 'switched_off' end;
  else
    return null;
  end if;
  insert into public.digital_grant_events (grant_id, event, actor)
  values (new.id, ev, auth.uid());
  return null;
end;
$$;
revoke execute on function public._digital_grant_guard()
  from public, anon, authenticated, service_role;
revoke execute on function public._digital_grant_log()
  from public, anon, authenticated, service_role;

drop trigger if exists digital_grants_guard on public.digital_grants;
create trigger digital_grants_guard before update on public.digital_grants
  for each row execute function public._digital_grant_guard();
drop trigger if exists digital_grants_log on public.digital_grants;
create trigger digital_grants_log after insert or update on public.digital_grants
  for each row execute function public._digital_grant_log();

-- ----------------------------------------------------------------------------
-- 2. The one access rule: the owner, a live membership, or an active grant.
--    Every database check of "does this family have the digital home" asks
--    this function, so switching a grant off reaches all of them at once.
-- ----------------------------------------------------------------------------
create or replace function public.has_digital_access(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.profiles p
                  where p.id = p_profile and p.role = 'owner')
      or exists (select 1 from public.memberships m
                  where m.profile_id = p_profile
                    and public.membership_live(m.status, m.current_period_end))
      or exists (select 1 from public.digital_grants g
                  where g.profile_id = p_profile and g.state = 'active');
$$;
revoke execute on function public.has_digital_access(uuid)
  from public, anon, authenticated;
grant execute on function public.has_digital_access(uuid) to service_role;

-- What the caller has, and why: 'owner', 'plan', 'grant' or 'none'. The site
-- asks this instead of reading memberships for the digital home.
create or replace function public.my_digital_access()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when not public.has_digital_access(auth.uid()) then 'none'
    when public.is_owner() then 'owner'
    when exists (select 1 from public.memberships m
                  where m.profile_id = auth.uid()
                    and public.membership_live(m.status, m.current_period_end))
      then 'plan'
    else 'grant' end;
$$;
revoke execute on function public.my_digital_access() from public, anon;
grant execute on function public.my_digital_access() to authenticated;

-- ----------------------------------------------------------------------------
-- 3. The existing checks now ask the one rule. Bodies are otherwise unchanged.
-- ----------------------------------------------------------------------------
-- Golden Key: kid_enter, kid_check and kid_record_listen all go through this.
create or replace function public._kid_full_access(p_profile uuid)
returns boolean
language sql security definer set search_path = public
as $$
  select public.has_digital_access(p_profile);
$$;
revoke execute on function public._kid_full_access(uuid)
  from public, anon, authenticated;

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
  used int;
begin
  if uid is null then
    raise exception 'sign-in required';
  end if;
  if not public.current_user_verified() then
    raise exception 'email verification required';
  end if;

  insert into public.listens (profile_id, week_start, count)
  values (uid, wk, 0)
  on conflict (profile_id, week_start) do nothing;

  if public.has_digital_access(uid) then
    update public.listens set count = count + 1
      where profile_id = uid and week_start = wk
      returning count into used;
    return jsonb_build_object('allowed', true, 'member', true,
                              'used', used, 'limit', null);
  end if;

  select coalesce((select (value)::int from public.settings
                   where key = 'free_listens_per_week'), 3) into lim;

  -- Lock the counter row so two listens racing in the same moment cannot
  -- both pass the cap check.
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
  if uid is null then raise exception 'sign-in required'; end if;
  if not public.current_user_verified() then raise exception 'email verification required'; end if;
  if not public.has_digital_access(uid) then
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

-- One change of behavior: tokens left over from this month can no longer be
-- spent once access has ended (a switched-off grant, or a plan that ran out).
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
  if not public.has_digital_access(uid) then
    return jsonb_build_object('spent', false, 'balance', 0);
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

-- ----------------------------------------------------------------------------
-- 4. When she pays: the family's own plan starting (or renewing) ends the
--    grant. Lives on the table, so checkout, takeover, renewals and the old
--    payment links are all covered and stripe-webhook does not change.
-- ----------------------------------------------------------------------------
create or replace function public._digital_grant_end_on_paid()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- The same lock claim and switch-on take, so a payment landing at that
  -- moment can never leave a grant on underneath a paid plan.
  perform pg_advisory_xact_lock(hashtext('bolk_grant_' || new.profile_id::text));
  update public.digital_grants set state = 'paid'
   where profile_id = new.profile_id and state = 'active';
  return null;
exception when others then
  -- A paid membership must always be saved, whatever happens here. A grant
  -- left on by a failure shows up in digital_grants_check() the same day.
  raise warning 'digital grant not ended for a paid plan: %', sqlerrm;
  return null;
end;
$$;
revoke execute on function public._digital_grant_end_on_paid()
  from public, anon, authenticated, service_role;
drop trigger if exists memberships_end_digital_grant on public.memberships;
create trigger memberships_end_digital_grant
  after insert or update on public.memberships
  for each row
  when (new.status = 'active' and new.funded_by = 'self')
  execute function public._digital_grant_end_on_paid();

-- True while Stripe is, or may still be, charging this family for a plan.
create or replace function public._has_own_plan(p_profile uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.memberships m
                  where m.profile_id = p_profile and m.funded_by = 'self'
                    and m.status in ('active','past_due'));
$$;
revoke execute on function public._has_own_plan(uuid)
  from public, anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 5. The owner's side
-- ----------------------------------------------------------------------------
create or replace function public._require_owner()
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_owner()
     or not public.current_user_verified() then
    raise exception 'only the owner can do this';
  end if;
  return auth.uid();
end;
$$;
revoke execute on function public._require_owner()
  from public, anon, authenticated, service_role;

create or replace function public._new_grant_token()
returns text
language sql
volatile
set search_path = public
as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;
create or replace function public._grant_token_hash(p_token text)
returns text
language sql
immutable
set search_path = public
as $$
  select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
$$;
revoke execute on function public._new_grant_token()
  from public, anon, authenticated, service_role;
revoke execute on function public._grant_token_hash(text)
  from public, anon, authenticated, service_role;

-- Make a link. The token is returned once and only its hash is stored.
-- p_email is optional: with it, only that email's account can use the link.
create or replace function public.owner_grant_create(
  p_label text, p_email text default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := public._require_owner();
  tok text := public._new_grant_token();
  em text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  g public.digital_grants%rowtype;
begin
  if em is not null and em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'that email does not look right';
  end if;
  insert into public.digital_grants (label, for_email, token_hash, created_by)
  values (btrim(p_label), em, public._grant_token_hash(tok), me)
  returning * into g;
  return jsonb_build_object('grant_id', g.id, 'token', tok,
                            'link_expires_at', g.link_expires_at);
end;
$$;

-- A fresh link for a grant nobody has used yet. The old link stops working.
create or replace function public.owner_grant_new_link(p_grant uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  tok text := public._new_grant_token();
  g public.digital_grants%rowtype;
begin
  perform public._require_owner();
  update public.digital_grants
     set token_hash = public._grant_token_hash(tok), state = 'offered',
         link_expires_at = now() + interval '14 days'
   where id = p_grant and profile_id is null
  returning * into g;
  if not found then
    raise exception 'this link was already used; use the switch instead';
  end if;
  return jsonb_build_object('grant_id', g.id, 'token', tok,
                            'link_expires_at', g.link_expires_at);
end;
$$;

-- The switch. Off works on a waiting link too: the link stops working.
create or replace function public.owner_grant_switch(p_grant uuid, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  pid uuid;
  g public.digital_grants%rowtype;
begin
  perform public._require_owner();
  if p_on is null then raise exception 'on or off is required'; end if;
  select profile_id into pid from public.digital_grants where id = p_grant;
  if not found then raise exception 'grant not found'; end if;
  if pid is not null then
    perform pg_advisory_xact_lock(hashtext('bolk_grant_' || pid::text));
  end if;
  select * into g from public.digital_grants where id = p_grant for update;

  if not p_on then
    -- 'paid' is already ended, and stays marked with why.
    if g.state in ('offered','active') then
      update public.digital_grants set state = 'off'
       where id = g.id returning * into g;
    end if;
    return jsonb_build_object('status', 'ok', 'state', g.state);
  end if;

  if g.state = 'active' then
    return jsonb_build_object('status', 'ok', 'state', 'active');
  end if;
  if g.profile_id is null then
    return jsonb_build_object('status', 'needs_link', 'state', g.state);
  end if;
  if public._has_own_plan(g.profile_id) then
    return jsonb_build_object('status', 'has_own_plan', 'state', g.state);
  end if;
  if exists (select 1 from public.digital_grants o
              where o.profile_id = g.profile_id and o.state = 'active') then
    return jsonb_build_object('status', 'already_on', 'state', g.state);
  end if;
  update public.digital_grants set state = 'active'
   where id = g.id returning * into g;
  return jsonb_build_object('status', 'ok', 'state', g.state);
end;
$$;

-- The list, for the owner's eyes only.
create or replace function public.owner_grants()
returns table (grant_id uuid, label text, state text, for_email text,
               account_email text, account_name text, claimed_at timestamptz,
               link_expires_at timestamptz, changed_at timestamptz,
               created_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  perform public._require_owner();
  return query
    select g.id, g.label, g.state, g.for_email, p.email, p.display_name,
           g.claimed_at, g.link_expires_at, g.updated_at, g.created_at
      from public.digital_grants g
      left join public.profiles p on p.id = g.profile_id
     order by g.created_at desc;
end;
$$;

-- ----------------------------------------------------------------------------
-- 6. The family's side: one signed-in tap uses the link
-- ----------------------------------------------------------------------------
create or replace function public.claim_digital_grant(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  my_email text;
  gid uuid;
  g public.digital_grants%rowtype;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  if public.is_owner() then
    return jsonb_build_object('status', 'owner');
  end if;
  select id into gid from public.digital_grants
   where token_hash = public._grant_token_hash(p_token);
  if not found then return jsonb_build_object('status', 'not_found'); end if;

  perform pg_advisory_xact_lock(hashtext('bolk_grant_' || me::text));
  select * into g from public.digital_grants where id = gid for update;

  if g.profile_id = me then
    return jsonb_build_object('status', case g.state
      when 'active' then 'ok' when 'paid' then 'has_own_plan'
      else 'switched_off' end);
  end if;
  if g.profile_id is not null then
    return jsonb_build_object('status', 'used');
  end if;
  if g.state <> 'offered' or g.token_hash <> public._grant_token_hash(p_token) then
    return jsonb_build_object('status', 'not_found');
  end if;
  if g.link_expires_at <= now() then
    return jsonb_build_object('status', 'expired');
  end if;
  -- auth.users, the address she really signs in with.
  select lower(u.email) into my_email from auth.users u where u.id = me;
  if g.for_email is not null and g.for_email is distinct from my_email then
    return jsonb_build_object('status', 'wrong_email');
  end if;
  -- None of the refusals below uses up the link.
  if exists (select 1 from public.digital_grants o
              where o.profile_id = me and o.state = 'active') then
    return jsonb_build_object('status', 'already_on');
  end if;
  if exists (select 1 from public.digital_grants o
              where o.profile_id = me and o.state = 'off') then
    return jsonb_build_object('status', 'switched_off');
  end if;
  if public._has_own_plan(me) then
    return jsonb_build_object('status', 'has_own_plan');
  end if;

  update public.digital_grants
     set state = 'active', profile_id = me, claimed_at = now()
   where id = g.id;
  return jsonb_build_object('status', 'ok');
end;
$$;

revoke execute on function public.owner_grant_create(text, text)      from public, anon;
revoke execute on function public.owner_grant_new_link(uuid)          from public, anon;
revoke execute on function public.owner_grant_switch(uuid, boolean)   from public, anon;
revoke execute on function public.owner_grants()                      from public, anon;
revoke execute on function public.claim_digital_grant(text)           from public, anon;
grant  execute on function public.owner_grant_create(text, text)      to authenticated;
grant  execute on function public.owner_grant_new_link(uuid)          to authenticated;
grant  execute on function public.owner_grant_switch(uuid, boolean)   to authenticated;
grant  execute on function public.owner_grants()                      to authenticated;
grant  execute on function public.claim_digital_grant(text)           to authenticated;

-- ----------------------------------------------------------------------------
-- 7. The Detective's daily read. Every "bad" must be 0. Ids only, no emails.
-- ----------------------------------------------------------------------------
create or replace function public.digital_grants_check()
returns table (check_name text, bad bigint, detail jsonb)
language sql
stable
security definer
set search_path = public
as $$
  with own as (select id from public.profiles where role = 'owner'),
  -- The newest event that switched each grant on or off.
  last_ev as (
    select distinct on (e.grant_id) e.grant_id, e.event, e.actor
      from public.digital_grant_events e where e.event <> 'new_link'
     order by e.grant_id, e.id desc),
  -- 1. Every active grant was made by Serg, and was last switched on by Serg
  --    or by the family that used his link.
  not_his as (
    select g.id from public.digital_grants g
      left join last_ev l on l.grant_id = g.id
     where g.state = 'active' and not coalesce(
       g.created_by in (select id from own)
       and exists (select 1 from public.digital_grant_events c
                    where c.grant_id = g.id and c.event = 'created'
                      and c.actor = g.created_by)
       and ((l.event = 'claimed' and l.actor = g.profile_id)
            or (l.event = 'switched_on' and l.actor in (select id from own))),
       false)),
  -- 2. A free grant left on under a paid plan.
  both_on as (
    select g.id from public.digital_grants g
      join public.memberships m on m.profile_id = g.profile_id
     where g.state = 'active' and m.status = 'active' and m.funded_by = 'self'),
  -- 3. Someone counted as paying with no Stripe subscription behind them.
  no_stripe as (
    select m.id from public.memberships m
     where m.funded_by = 'self' and m.status in ('active','past_due')
       and m.stripe_subscription_id is null),
  -- 4. A book order that no Stripe checkout or invoice stands behind.
  free_book as (
    select c.cycle_id as id from public.personalization_cycles c
     where c.stripe_ref is null or c.stripe_ref !~ '^(cs|in)_')
  select 'active grant not made or switched on by the owner',
         (select count(*) from not_his), (select jsonb_agg(id) from not_his)
  union all select 'active grant under a paid plan',
         (select count(*) from both_on), (select jsonb_agg(id) from both_on)
  union all select 'paying member with no Stripe subscription',
         (select count(*) from no_stripe), (select jsonb_agg(id) from no_stripe)
  union all select 'book order with no Stripe payment',
         (select count(*) from free_book), (select jsonb_agg(id) from free_book)
  union all select 'exactly one owner account',
         (select abs(count(*) - 1) from own), null
  union all select 'counts, for the report', 0, jsonb_build_object(
    'grants_active',  (select count(*) from public.digital_grants where state = 'active'),
    'links_waiting',  (select count(*) from public.digital_grants where state = 'offered'),
    'switched_off',   (select count(*) from public.digital_grants where state = 'off'),
    'ended_by_paying',(select count(*) from public.digital_grants where state = 'paid'),
    'made_last_24h',  (select count(*) from public.digital_grants
                        where created_at > now() - interval '24 hours'),
    'paying_members', (select count(*) from public.memberships
                        where funded_by = 'self' and status in ('active','past_due')
                          and stripe_subscription_id is not null));
$$;
revoke execute on function public.digital_grants_check()
  from public, anon, authenticated;
grant execute on function public.digital_grants_check() to service_role;
