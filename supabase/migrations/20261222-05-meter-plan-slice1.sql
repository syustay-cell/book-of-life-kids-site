-- ============================================================================
-- Book of Life Kids — Meter Plan, SLICE 1: REFERRAL CORE
-- Written 2026-12-22 (Serg approved the Meter Plan, 2026-12-22 6:13 PM).
-- Run AFTER 20261221-11-membership-schema.sql. Idempotent: safe to re-run.
--
-- The Meter Plan REPLACES the free-month meter. This slice removes the
-- free-month claim path (claim_free_month / use_free_month /
-- free_month_credits) and rebuilds referrals on the new rules:
--   * Signup drop: +1 to the referrer when a referred account attaches
--     (attach_referral succeeds), ledger kind 'referral_signup', ref
--     'referral_signup:<referred_profile>' (unique per referred profile).
--     Capped lifetime at the first FIVE signup drops per referrer.
--   * Paying drop: +4 when the referred account becomes a paying
--     self-funded member (setting meter_units_per_paying_referral = 4).
--     attach_referral ALSO checks at attach time: if the friend is
--     already a paying self-funded member, the +4 lands then.
--   * Privacy: the referrer no longer reads referrals rows directly (no
--     email, no profile id). The safe RPC my_referrals() returns only
--     ordinal + state + created_at. my_meter() no longer returns ledger
--     refs (which carried the referred profile id).
--   * Decision 8 top-up: ONE-TIME, idempotent step — past paying
--     referrals are topped up to 5 units (1 signup + 4 paying) and past
--     gifts are re-counted to 1 unit per month RECEIVED (term_months).
--     Written as a verified no-op at zero referrals / zero gifts.
-- ============================================================================

-- ============================================================================
-- 1. meter_ledger — allow kind 'referral_signup'
-- ============================================================================
alter table public.meter_ledger
  drop constraint if exists meter_ledger_kind_check;
alter table public.meter_ledger
  add constraint meter_ledger_kind_check
  check (kind in ('referral','referral_signup','gift','claim','adjust'));

-- The ledger's idempotency key: one credit per ref for referral, signup
-- and gift rows. (Webhook / attach retries can never double-credit.)
drop index if exists public.meter_ledger_credit_once;
create unique index if not exists meter_ledger_credit_once
  on public.meter_ledger (ref)
  where kind in ('referral','referral_signup','gift') and ref is not null;

-- ============================================================================
-- 2. settings — the Meter Plan knobs
-- ============================================================================
insert into public.settings (key, value, description) values
  ('meter_units_per_paying_referral', '4'::jsonb,
   'Meter Plan: drops credited to the referrer when a referred account becomes a paying member.'),
  ('meter_units_per_signup_referral', '1'::jsonb,
   'Meter Plan: drops credited to the referrer when a referred account attaches (signup).'),
  ('meter_signup_referral_cap', '5'::jsonb,
   'Meter Plan: lifetime cap on signup drops per referrer (the first five signup-only friends).')
on conflict (key) do update
  set value = excluded.value, description = excluded.description
  where settings.key = 'meter_units_per_paying_referral'
    and settings.value = '3'::jsonb;

update public.settings
   set description = 'Meter Plan: units that fill the meter — at 10 a book is won.'
 where key = 'meter_units_full' and value = '10'::jsonb;
update public.settings
   set description = 'Meter Plan: drops credited to the giver per month of gift purchased.'
 where key = 'meter_units_per_gift_month';

-- ============================================================================
-- 3. RLS — the referrer never reads a referrals row directly
--    (only the referred account sees its own row; owner sees all)
-- ============================================================================
drop policy if exists referrals_select_parties_or_owner on public.referrals;
drop policy if exists referrals_select_self_or_owner on public.referrals;
create policy referrals_select_self_or_owner on public.referrals
  for select to authenticated
  using (public.current_user_verified()
         and (referred_profile = auth.uid() or public.is_owner()));

-- ============================================================================
-- 4. my_referrals() — the safe referrer view (NO email, NO profile id)
--    Returns only a display ordinal, the state, and the join date.
-- ============================================================================
create or replace function public.my_referrals()
returns table (ordinal int, state text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  return query
    select (row_number() over (order by r.created_at, r.id))::int,
           r.state,
           r.created_at
    from public.referrals r
    where r.referrer_profile = me
    order by r.created_at, r.id;
end;
$$;
revoke execute on function public.my_referrals() from public, anon;
grant execute on function public.my_referrals() to authenticated;

-- ============================================================================
-- 5. my_meter() — no free-month fields, no raw refs (refs carried the
--    referred friend's profile id)
-- ============================================================================
create or replace function public.my_meter()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  full_at int := public._meter_setting('meter_units_full', 10);
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  return jsonb_build_object(
    'units', public._meter_units(me),
    'full_at', full_at,
    'recent', coalesce((select jsonb_agg(jsonb_build_object(
                          'kind', kind, 'units', units,
                          'created_at', created_at) order by created_at desc)
                        from (select * from public.meter_ledger
                              where profile_id = me
                              order by created_at desc limit 20) t),
                       '[]'::jsonb)
  );
end;
$$;
revoke execute on function public.my_meter() from public, anon;
grant execute on function public.my_meter() to authenticated;

-- ============================================================================
-- 6. The free-month claim path comes OUT (Meter Plan: no parallel track)
-- ============================================================================
drop function if exists public.claim_free_month();
drop function if exists public.use_free_month();
drop table if exists public.free_month_credits;

-- ============================================================================
-- 7. attach_referral(referrer) — signup drop + paying-now check
-- ============================================================================
create or replace function public.attach_referral(p_referrer uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  my_email text;
  ins_id uuid;
  signup_per int := public._meter_setting('meter_units_per_signup_referral', 1);
  signup_cap int := public._meter_setting('meter_signup_referral_cap', 5);
  signup_used int;
  pay_per int := public._meter_setting('meter_units_per_paying_referral', 4);
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  if p_referrer is null or p_referrer = me then
    return jsonb_build_object('attached', false, 'reason', 'no referrer');
  end if;
  if not exists (select 1 from public.profiles where id = p_referrer) then
    return jsonb_build_object('attached', false, 'reason', 'no referrer');
  end if;
  select email into my_email from public.profiles where id = me;
  perform pg_advisory_xact_lock(hashtext('bolk_ref_attach_' || me::text));
  insert into public.referrals (referrer_profile, referred_profile, referred_email)
  values (p_referrer, me, my_email)
  on conflict (referred_profile) do nothing
  returning id into ins_id;

  if ins_id is not null then
    -- Signup drop: +1, lifetime capped at the first FIVE signup drops.
    select count(*) into signup_used
      from public.meter_ledger
     where profile_id = p_referrer and kind = 'referral_signup';
    if signup_used < signup_cap then
      insert into public.meter_ledger (profile_id, kind, units, ref)
      values (p_referrer, 'referral_signup', signup_per,
              'referral_signup:' || me::text)
      on conflict do nothing;
    end if;
    -- Claude's amendment: if the friend is ALREADY a paying self-funded
    -- member at attach time, credit the paying drop now — never wait
    -- for a renewal.
    if exists (select 1 from public.memberships
               where profile_id = me and status = 'active'
                 and funded_by = 'self') then
      update public.referrals set state = 'paying' where id = ins_id;
      insert into public.meter_ledger (profile_id, kind, units, ref)
      values (p_referrer, 'referral', pay_per, 'referral:' || me::text)
      on conflict do nothing;
      update public.referrals set state = 'credited' where id = ins_id;
    end if;
  end if;

  return jsonb_build_object(
    'attached', exists (select 1 from public.referrals
                        where referred_profile = me and referrer_profile = p_referrer),
    'state', (select state from public.referrals where referred_profile = me));
end;
$$;
revoke execute on function public.attach_referral(uuid) from public, anon;
grant execute on function public.attach_referral(uuid) to authenticated;

-- ============================================================================
-- 8. credit_referral_if_pending(profile) — paying drop +4 (was +3)
-- ============================================================================
create or replace function public.credit_referral_if_pending(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.referrals%rowtype;
  per int := public._meter_setting('meter_units_per_paying_referral', 4);
begin
  select * into r from public.referrals
   where referred_profile = p_profile and state <> 'credited';
  if not found then
    return;
  end if;
  -- Only a SELF-funded active membership counts (a gift or sponsorship
  -- reaching her is not "becoming a paying member").
  if not exists (select 1 from public.memberships
                 where profile_id = p_profile
                   and status = 'active' and funded_by = 'self') then
    return;
  end if;
  update public.referrals set state = 'paying' where id = r.id;
  insert into public.meter_ledger (profile_id, kind, units, ref)
  values (r.referrer_profile, 'referral', per, 'referral:' || p_profile::text)
  on conflict do nothing;
  update public.referrals set state = 'credited' where id = r.id;
end;
$$;
revoke execute on function public.credit_referral_if_pending(uuid)
  from public, anon, authenticated;
grant execute on function public.credit_referral_if_pending(uuid)
  to service_role;

-- ============================================================================
-- 9. Decision 8 top-up — ONE-TIME, idempotent, verified no-op at zero
--    * past paying referrals: total becomes 5 (1 signup + 4 paying)
--    * past gifts: target units = 1 per month RECEIVED (term_months)
--    New ledger rows only (kind 'adjust'); no existing row is edited.
-- ============================================================================
do $$
declare
  v_paid int := 0;
  v_gifts int := 0;
  r record;
  g record;
  cur int;
  target int;
  per int := public._meter_setting('meter_units_per_gift_month', 1);
  delta int;
begin
  perform pg_advisory_xact_lock(hashtext('bolk_meter_plan_topup'));
  if exists (select 1 from public.settings
             where key = 'meter_plan_decision8_topup') then
    raise notice 'Meter Plan Decision 8 top-up already applied — no-op';
    return;
  end if;

  for r in select * from public.referrals where state = 'credited' loop
    select coalesce(sum(units), 0) into cur
      from public.meter_ledger
     where profile_id = r.referrer_profile
       and kind in ('referral', 'referral_signup')
       and ref in ('referral:' || r.referred_profile::text,
                   'referral_signup:' || r.referred_profile::text);
    delta := 5 - cur;
    if delta <> 0 then
      insert into public.meter_ledger (profile_id, kind, units, ref)
      values (r.referrer_profile, 'adjust', delta,
              'topup:referral:' || r.referred_profile::text);
    end if;
    v_paid := v_paid + 1;
  end loop;

  for g in select gf.id, gf.giver_profile, gf.term_months
             from public.gifts gf
            where exists (select 1 from public.meter_ledger l
                          where l.ref = 'gift:' || gf.id::text) loop
    select coalesce(sum(units), 0) into cur
      from public.meter_ledger
     where ref in ('gift:' || g.id::text, 'topup:gift:' || g.id::text);
    target := per * g.term_months;
    delta := target - cur;
    if delta <> 0 then
      insert into public.meter_ledger (profile_id, kind, units, ref)
      values (g.giver_profile, 'adjust', delta,
              'topup:gift:' || g.id::text);
    end if;
    v_gifts := v_gifts + 1;
  end loop;

  insert into public.settings (key, value, description)
  values ('meter_plan_decision8_topup', 'true'::jsonb,
          'One-time Meter Plan Decision 8 top-up marker (past paying referrals 3->5, gifts re-counted).')
  on conflict (key) do nothing;
  raise notice 'Meter Plan Decision 8 top-up complete: % paid referrals, % gifts re-counted',
    v_paid, v_gifts;
end $$;
