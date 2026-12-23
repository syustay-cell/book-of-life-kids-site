-- ============================================================================
-- Webhook follow-up patch (2026-12-23) — STAGED ONLY, not applied.
-- Builds on the as-applied record through 20261222-04. New dated file (never
-- edit an applied file). Covers:
--   (a) gift active-months cap-12 PER GIFT (no cap across stacked gifts):
--       activate_gift() clamps one gift's term at 12 months; gifts.term_months
--       is already constrained to 1/2/3/6/12.
--   (b) a canceled family keeps access to period end: new predicate
--       membership_live(status, current_period_end) treats a canceled row
--       whose paid current_period_end is still in the future as live;
--       record_listen(), grant_monthly_tokens(), _kid_full_access(),
--       claim_gift() and gift_sweep() now use it.
--   (d) save the gift-box shipping address: gifts gains ship_name +
--       ship_address (written by stripe-webhook on a paid gift checkout).
--       The address stays with the buyer: authenticated clients get no
--       SELECT privilege on those two columns, and my_received_gifts()
--       never returns them (the receiver sees only the buyer's email first
--       part and her own family name).
--   (e) carry the address into renewals: memberships gains ship_name +
--       ship_address, saved at checkout and read by the renewal queue path.
-- (c) the box count is webhook-only (no schema change): the webhook selects
-- only the children whose boxes were paid for.
--
-- Gift term & queueing (Claude review 2026-12-23):
--   * A gift claimed while the family is still paid ahead EXTENDS from the
--     current paid-through date (never replaces paid time).
--   * Calendar-month addition is exact (paid to 2026-07-01 + 12 months ends
--     2027-07-01, never 2026-06-30).
--   * Gifts QUEUE: a second gift starts when the first gift (or the paid
--     period) ends; two gifts never run concurrently.
--   * activate_gift() verifies the amount server-side from our own price
--     rules (child count + term + purchase date) and the paid amount.
--   * my_received_gifts() returns the gift's TRUE scheduled start/end so
--     the claim UI states the real start date.
--
-- Idempotent: IF NOT EXISTS / CREATE OR REPLACE throughout (my_received_gifts
-- is dropped first because its return columns change).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Address storage (d + e)
-- ----------------------------------------------------------------------------
alter table public.gifts
  add column if not exists ship_name text;
alter table public.gifts
  add column if not exists ship_address jsonb;
comment on column public.gifts.ship_name is
  'Shipping name captured at the paid gift checkout (box gifts); private to the buyer, never returned to the receiver.';
comment on column public.gifts.ship_address is
  'Shipping address JSON captured at the paid gift checkout; private to the buyer, never returned to the receiver.';

alter table public.memberships
  add column if not exists ship_name text;
alter table public.memberships
  add column if not exists ship_address jsonb;
comment on column public.memberships.ship_name is
  'Shipping name saved from the subscription checkout; carried into each renewal cycle so paid boxes always have a ship-to.';
comment on column public.memberships.ship_address is
  'Shipping address JSON saved from the subscription checkout; carried into each renewal cycle so paid boxes always have a ship-to.';

-- ADDRESS LEAK FIX (case 1): the receiver has RLS read on her gift row, so
-- selecting the whole row would expose the buyer's ship_name/ship_address.
-- Replace the table-wide SELECT grant with a column list that excludes the
-- two private shipping columns. (Service role and the SECURITY DEFINER
-- functions are unaffected; all client reads go through the RPCs.)
revoke select on public.gifts from authenticated;
grant select (
  id, giver_profile, receiver_name, receiver_email, child_count,
  box_child_names, tier, monthly_cents, term_months, charged_months,
  amount_cents, stripe_checkout_session_id, stripe_payment_intent_id,
  status, starts_at, ends_at, claimed_by, claimed_at, takeover_state,
  takeover_subscription_id, created_at, updated_at
) on public.gifts to authenticated;

-- ----------------------------------------------------------------------------
-- 2. Access predicate (b): live while the paid period runs — active, or
--    canceled with a current_period_end still in the future.
-- ----------------------------------------------------------------------------
create or replace function public.membership_live(
  p_status text, p_period_end timestamptz)
returns boolean
language sql
stable
set search_path = public
as $$
  select (p_status = 'active'
          and (p_period_end is null or p_period_end > now()))
      or (p_status = 'canceled'
          and p_period_end is not null and p_period_end > now());
$$;
revoke execute on function public.membership_live(text, timestamptz)
  from public, anon, authenticated;
grant execute on function public.membership_live(text, timestamptz)
  to service_role;

-- ----------------------------------------------------------------------------
-- 3. Webhook follow-up function bodies
-- ----------------------------------------------------------------------------

-- record_listen(): member check now uses membership_live().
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
    where m.profile_id = uid
      and public.membership_live(m.status, m.current_period_end)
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

-- grant_monthly_tokens(): member check now uses membership_live().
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
  if not exists (select 1 from public.memberships m
                 where m.profile_id = uid
                   and public.membership_live(m.status, m.current_period_end))
     and not exists (select 1 from public.profiles p
                     where p.id = uid and p.role = 'owner')
  then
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

-- _kid_full_access(): full-access check now uses membership_live().
create or replace function public._kid_full_access(p_profile uuid)
returns boolean
language sql security definer set search_path = public
as $$
  select coalesce(
    (select role = 'owner' from public.profiles where id = p_profile), false)
  or exists (
    select 1 from public.memberships m
    where m.profile_id = p_profile
      and public.membership_live(m.status, m.current_period_end)
  );
$$;

-- ----------------------------------------------------------------------------
-- Gift pricing + scheduling helpers (cases 2, 3, 4, 5)
-- ----------------------------------------------------------------------------

-- One gift's calendar length, capped at 12 months PER GIFT. Stacked gifts
-- are allowed — there is no cap across gifts.
create or replace function public._gift_clamp_months(p_months int)
returns int
language sql
immutable
set search_path = public
as $$
  select greatest(1, least(coalesce(p_months, 1), 12));
$$;

-- Expected monthly price for a gift, matching create-checkout's rules
-- (monthly(n); dated price switch 2027-01-21 05:00 UTC = midnight NY).
create or replace function public._gift_expected_monthly(
  p_child_count int, p_at timestamptz)
returns int
language sql
immutable
set search_path = public
as $$
  select case
    when p_child_count <= 0 then
      case when p_at >= timestamptz '2027-01-21 05:00:00+00' then 1500 else 1000 end
    when p_child_count = 1 then
      (case when p_at >= timestamptz '2027-01-21 05:00:00+00' then 1500 else 1000 end) + 3600
    when p_child_count = 2 then
      (case when p_at >= timestamptz '2027-01-21 05:00:00+00' then 1500 else 1000 end) + 7200
    when p_child_count = 3 then 10000
    else 10000 + 3300 * (p_child_count - 3)
  end;
$$;

-- Expected one-time charge for a gift: monthly(n) * charged months
-- (a 12-month gift is paid as 10 months).
create or replace function public._gift_expected_amount(
  p_child_count int, p_term_months int, p_at timestamptz)
returns int
language sql
immutable
set search_path = public
as $$
  select public._gift_expected_monthly(p_child_count, p_at)
       * case when p_term_months = 12 then 10 else p_term_months end;
$$;

-- When a gift for this receiver will START: the first free moment after
-- everything the family already has — a live paid/gift period through its
-- current_period_end, and every earlier claimed gift's scheduled end — never
-- in the past. Two gifts therefore queue: the second starts when the first
-- ends (cases 2 and 4).
create or replace function public._gift_projected_start(
  p_profile uuid, p_exclude_gift uuid default null)
returns timestamptz
language sql
stable
security definer
set search_path = public
as $$
  select greatest(
    now(),
    coalesce((
      select m.current_period_end from public.memberships m
       where m.profile_id = p_profile
         and public.membership_live(m.status, m.current_period_end)
    ), now()),
    coalesce((
      select max(x.ends_at) from public.gifts x
       where x.claimed_by = p_profile
         and x.status = 'claimed'
         and x.id is distinct from p_exclude_gift
         and x.ends_at > now()
    ), now())
  );
$$;

-- Activate the next queued gift for a receiver who has NO live coverage.
-- Keeps each gift's already-scheduled window when it has begun (so the
-- second gift starts exactly when the first ends); if coverage lapsed early
-- (the next gift was scheduled in the future), reflows the queue to start
-- now. Returns the activated gift id, or null when nothing activated.
create or replace function public._gift_activate_next(p_profile uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  mem public.memberships%rowtype;
  g public.gifts%rowtype;
  q record;
  cursor timestamptz;
  g_end timestamptz;
begin
  select * into mem from public.memberships where profile_id = p_profile;
  if mem.profile_id is not null
     and public.membership_live(mem.status, mem.current_period_end) then
    return null;  -- a live membership (own or an active gift) is already running
  end if;

  select * into g from public.gifts
   where claimed_by = p_profile and status = 'claimed' and ends_at > now()
   order by starts_at asc nulls last, claimed_at asc nulls last, created_at asc, id asc
   limit 1
   for update;
  if not found then return null; end if;

  if g.starts_at is null or g.starts_at > now() then
    -- Early lapse: no coverage now, so the queue starts now and each gift
    -- follows the one before it, sequentially.
    cursor := now();
    for q in
      select id, term_months from public.gifts
       where claimed_by = p_profile and status = 'claimed' and ends_at > now()
       order by starts_at asc nulls last, claimed_at asc nulls last, created_at asc, id asc
    loop
      g_end := cursor + (public._gift_clamp_months(q.term_months) || ' months')::interval;
      update public.gifts set starts_at = cursor, ends_at = g_end where id = q.id;
      cursor := g_end;
    end loop;
    select * into g from public.gifts where id = g.id;
  end if;

  insert into public.memberships
    (profile_id, status, funded_by, tier, gift_id,
     stripe_customer_id, stripe_subscription_id, current_period_end)
  values (p_profile, 'active', 'gift', g.tier, g.id, null, null, g.ends_at)
  on conflict (profile_id) do update
    set status = 'active', funded_by = 'gift', tier = excluded.tier,
        gift_id = excluded.gift_id, stripe_customer_id = null,
        stripe_subscription_id = null,
        current_period_end = excluded.current_period_end,
        updated_at = now();
  return g.id;
end;
$$;

-- claim_gift(): a still-paid canceled membership still defers the gift.
-- A claim schedules the gift after the family's current paid-through date
-- and any earlier queued gift (never replaces paid time; never concurrency),
-- and the returned note names the TRUE start date.
create or replace function public.claim_gift(p_gift uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  my_email text;
  g public.gifts%rowtype;
  mem public.memberships%rowtype;
  v_start timestamptz;
  v_end timestamptz;
  v_active uuid;
  v_new_claim boolean := false;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  select email into my_email from public.profiles where id = me;
  select * into g from public.gifts where id = p_gift for update;
  if not found then
    raise exception 'gift not found';
  end if;
  if lower(g.receiver_email) <> lower(my_email) then
    raise exception 'this gift is addressed to a different email';
  end if;
  if g.status not in ('funded','claimed') then
    raise exception 'this gift cannot be claimed now (status %)', g.status;
  end if;
  if g.claimed_by is not null and g.claimed_by <> me then
    raise exception 'this gift was already claimed';
  end if;
  if g.ends_at is not null and g.ends_at <= now() then
    raise exception 'this gift''s term has ended';
  end if;

  if g.claimed_by is null then
    v_new_claim := true;
    update public.gifts
       set claimed_by = me, claimed_at = now(), status = 'claimed',
           takeover_state = case when takeover_state = 'none'
                                 then 'offered' else takeover_state end
     where id = g.id
     returning * into g;
  end if;

  if v_new_claim or g.starts_at is null or g.ends_at is null then
    -- Schedule THIS gift on its FIRST claim: after the family's
    -- paid-through date and any earlier claimed gift. Exact calendar
    -- months (paid to 2026-07-01 plus 12 months ends 2027-07-01). A repeat
    -- claim (same receiver) keeps the gift's stored schedule.
    v_start := public._gift_projected_start(me, g.id);
    v_end := v_start + (public._gift_clamp_months(g.term_months) || ' months')::interval;
    update public.gifts set starts_at = v_start, ends_at = v_end where id = g.id;
  else
    v_start := g.starts_at;
    v_end := g.ends_at;
  end if;

  select * into mem from public.memberships where profile_id = me;
  if mem.profile_id is not null
     and public.membership_live(mem.status, mem.current_period_end) then
    if mem.funded_by = 'gift' and mem.gift_id = g.id then
      return jsonb_build_object('claimed', true, 'activated', true,
        'tier', g.tier, 'starts_at', v_start, 'ends_at', v_end,
        'covered_through', v_end,
        'note', 'Your gift is active through '
                || to_char(v_end, 'FMMonth FMDD, YYYY') || '.');
    end if;
    return jsonb_build_object('claimed', true, 'activated', false,
      'starts_at', v_start, 'ends_at', v_end,
      'note', 'Your current membership keeps running. Your gift runs from '
              || to_char(v_start, 'FMMonth FMDD, YYYY') || ' through '
              || to_char(v_end, 'FMMonth FMDD, YYYY') || '.');
  end if;

  -- No live coverage now: activate the earliest queued gift whose window
  -- has begun (this one, unless an earlier claimed gift is already due).
  v_active := public._gift_activate_next(me);
  select starts_at, ends_at into v_start, v_end from public.gifts where id = g.id;
  if v_active = g.id then
    return jsonb_build_object('claimed', true, 'activated', true,
      'tier', g.tier, 'starts_at', v_start, 'ends_at', v_end,
      'covered_through', v_end,
      'note', 'Your gift starts today and runs through '
              || to_char(v_end, 'FMMonth FMDD, YYYY') || '.');
  end if;
  return jsonb_build_object('claimed', true, 'activated', false,
    'starts_at', v_start, 'ends_at', v_end,
    'note', 'Your gift is queued and runs from '
            || to_char(v_start, 'FMMonth FMDD, YYYY') || ' through '
            || to_char(v_end, 'FMMonth FMDD, YYYY') || '.');
end;
$$;
revoke execute on function public.claim_gift(uuid) from public, anon;
grant execute on function public.claim_gift(uuid) to authenticated;

-- my_received_gifts() — what is waiting for / covering the caller.
-- PRIVACY (case 1): returns ONLY the buyer's email first part and the
-- receiver's own family name (receiver_name) — never the buyer's full
-- name, email, or shipping address. The shipping address stays with the
-- buyer. Also returns the gift's TRUE start/end (projected for a funded
-- gift) so the claim words can state the real start (case 6).
drop function if exists public.my_received_gifts();
create or replace function public.my_received_gifts()
returns table (gift_id uuid, giver_email_hint text, receiver_name text,
               child_count int, box_child_names text[], tier text,
               term_months int, status text, takeover_state text,
               starts_at timestamptz, ends_at timestamptz,
               claimed_by_me boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  my_email text;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  select email into my_email from public.profiles where id = me;
  return query
    select g.id,
           coalesce(nullif(split_part(coalesce(p.email, ''), '@', 1), ''),
                    'A friend'),
           g.receiver_name,
           g.child_count, g.box_child_names, g.tier, g.term_months,
           g.status, g.takeover_state,
           case when g.status = 'funded'
                then public._gift_projected_start(me, g.id)
                else g.starts_at end,
           case when g.status = 'funded'
                then public._gift_projected_start(me, g.id)
                     + (public._gift_clamp_months(g.term_months) || ' months')::interval
                else g.ends_at end,
           (g.claimed_by = me)
    from public.gifts g
    join public.profiles p on p.id = g.giver_profile
    where lower(g.receiver_email) = lower(my_email)
      and g.status in ('funded','claimed','completed','taken_over')
    order by g.created_at desc;
end;
$$;
revoke execute on function public.my_received_gifts() from public, anon;
grant execute on function public.my_received_gifts() to authenticated;

-- gift_sweep(): deferred activations respect a canceled membership's paid
-- period AND queue multiple gifts sequentially. Endings run first so the
-- next queued gift can start at the moment the previous one ends.
create or replace function public.gift_sweep()
returns table (gift_id uuid, receiver_profile uuid, receiver_email text,
               giver_name text, event text, ends_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.gifts%rowtype;
  r record;
begin
  perform pg_advisory_xact_lock(hashtext('bolk_gift_sweep'));

  -- 1. Term endings
  -- (columns alias-qualified throughout this function: ends_at is also
  -- an OUT parameter name, and plpgsql would otherwise resolve the
  -- bare word to the variable instead of the column)
  for g in
    select gf.* from public.gifts gf
     where gf.status in ('funded','claimed') and gf.ends_at <= now()
     for update
  loop
    if g.status = 'funded' then
      update public.gifts set status = 'expired_unclaimed' where id = g.id;
    else
      update public.gifts set status = 'completed' where id = g.id;
      if g.takeover_state = 'offered' or g.takeover_state = 'checkout_opened' then
        update public.gifts set takeover_state = 'declined' where id = g.id;
      end if;
    end if;
    -- Pause a membership this gift is still funding (progress saved:
    -- nothing under children/progress is touched, ever). Alias-
    -- qualified: bare "gift_id" would collide with the OUT parameter.
    update public.memberships m
       set status = 'canceled', updated_at = now()
     where m.gift_id = g.id and m.funded_by = 'gift'
       and m.stripe_subscription_id is null;
    gift_id := g.id;
    receiver_profile := g.claimed_by;
    receiver_email := g.receiver_email;
    select display_name into giver_name from public.profiles
     where id = g.giver_profile;
    event := 'ended';
    ends_at := g.ends_at;
    return next;
  end loop;

  -- 2. Activate the next queued claimed gift wherever no live coverage is
  -- running (own membership lapsed, or the previous gift just ended). The
  -- helper keeps the scheduled window when it has begun and reflows the
  -- queue to start now if coverage lapsed early.
  for r in
    select distinct gf.claimed_by as pid from public.gifts gf
     where gf.status = 'claimed' and gf.claimed_by is not null
       and gf.ends_at > now()
  loop
    perform public._gift_activate_next(r.pid);
  end loop;

  -- 3. Heads-up: ending within 7 days, claimed, no takeover completed
  for g in
    select gf.* from public.gifts gf
     where gf.status = 'claimed' and gf.takeover_state <> 'completed'
       and gf.ends_at > now() and gf.ends_at <= now() + interval '7 days'
  loop
    gift_id := g.id;
    receiver_profile := g.claimed_by;
    receiver_email := g.receiver_email;
    select display_name into giver_name from public.profiles
     where id = g.giver_profile;
    event := 'ending_soon';
    ends_at := g.ends_at;
    return next;
  end loop;
  return;
end;
$$;

-- activate_gift(): active-months cap-12 (per gift) AND server-side amount
-- verification: recomputes the expected price from the gift's own order
-- fields (child count, term, purchase date) and compares both the recorded
-- amount and the amount Stripe says was paid. A $1 or $0.01 gift can never
-- activate.
create or replace function public.activate_gift(
  p_checkout_session_id text, p_payment_intent_id text, p_amount_cents int)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.gifts%rowtype;
  per int := public._meter_setting('meter_units_per_gift_month', 1);
  expected_monthly int;
  expected_charged int;
  expected_amount int;
begin
  select * into g from public.gifts
   where stripe_checkout_session_id = p_checkout_session_id
   for update;
  if not found then
    raise exception 'activate_gift: no gift for session %', p_checkout_session_id;
  end if;
  if g.status <> 'pending_payment' then
    return;  -- already activated (webhook retry): no double credit, ever
  end if;

  -- SERVER-SIDE AMOUNT VERIFICATION (review case 5).
  if g.term_months not in (1, 2, 3, 6, 12) then
    raise exception 'activate_gift: invalid gift term %', g.term_months;
  end if;
  if g.child_count is null or g.child_count < 0 or g.child_count > 12 then
    raise exception 'activate_gift: invalid child count %', g.child_count;
  end if;
  expected_monthly := public._gift_expected_monthly(g.child_count, g.created_at);
  expected_charged := case when g.term_months = 12 then 10 else g.term_months end;
  expected_amount := public._gift_expected_amount(g.child_count, g.term_months, g.created_at);
  if g.monthly_cents is distinct from expected_monthly then
    raise exception 'activate_gift: monthly price mismatch (recorded %, expected %)',
      g.monthly_cents, expected_monthly;
  end if;
  if g.charged_months is distinct from expected_charged then
    raise exception 'activate_gift: charged months mismatch (recorded %, expected %)',
      g.charged_months, expected_charged;
  end if;
  if g.amount_cents is distinct from expected_amount then
    raise exception 'activate_gift: recorded amount mismatch (recorded %, expected %)',
      g.amount_cents, expected_amount;
  end if;
  if p_amount_cents is null or p_amount_cents <= 0
     or p_amount_cents is distinct from expected_amount
     or p_amount_cents is distinct from g.amount_cents then
    raise exception 'activate_gift: amount mismatch (paid %, expected %)',
      p_amount_cents, expected_amount;
  end if;

  update public.gifts
     set status = 'funded',
         stripe_payment_intent_id = p_payment_intent_id,
         starts_at = now(),
         -- ACTIVE-MONTHS CAP: one gift never runs more than 12 months.
         -- (gifts.term_months is already constrained to 1/2/3/6/12;
         -- this clamp is the belt-and-braces guard at activation. It is
         -- PER GIFT — stacked gifts are allowed.)
         ends_at = now() + (public._gift_clamp_months(g.term_months)
                            || ' months')::interval
   where id = g.id;
  insert into public.meter_ledger (profile_id, kind, units, ref)
  values (g.giver_profile, 'gift', per * g.charged_months,
          'gift:' || g.id::text)
  on conflict do nothing;
end;
$$;
revoke execute on function public.activate_gift(text, text, int)
  from public, anon, authenticated;
grant execute on function public.activate_gift(text, text, int)
  to service_role;

-- Helper execution lockdown: internal only (called by the SECURITY DEFINER
-- functions above and by service_role paths).
revoke execute on function public._gift_clamp_months(int)
  from public, anon, authenticated;
revoke execute on function public._gift_expected_monthly(int, timestamptz)
  from public, anon, authenticated;
revoke execute on function public._gift_expected_amount(int, int, timestamptz)
  from public, anon, authenticated;
revoke execute on function public._gift_projected_start(uuid, uuid)
  from public, anon, authenticated;
revoke execute on function public._gift_activate_next(uuid)
  from public, anon, authenticated;
grant execute on function public._gift_clamp_months(int) to service_role;
grant execute on function public._gift_expected_monthly(int, timestamptz) to service_role;
grant execute on function public._gift_expected_amount(int, int, timestamptz) to service_role;
grant execute on function public._gift_projected_start(uuid, uuid) to service_role;
grant execute on function public._gift_activate_next(uuid) to service_role;
