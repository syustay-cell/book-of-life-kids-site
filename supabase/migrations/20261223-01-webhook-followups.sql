-- ============================================================================
-- Webhook follow-up patch (2026-12-23) — STAGED ONLY, not applied.
-- Builds on the as-applied record through 20261222-04. New dated file (never
-- edit an applied file). Covers:
--   (a) gift active-months cap-12: activate_gift() clamps the active term at
--       12 months (gifts.term_months is already constrained to 1/2/3/6/12).
--   (b) a canceled family keeps access to period end: new predicate
--       membership_live(status, current_period_end) treats a canceled row
--       whose paid current_period_end is still in the future as live;
--       record_listen(), grant_monthly_tokens(), _kid_full_access(),
--       claim_gift() and gift_sweep() now use it.
--   (d) save the gift-box shipping address: gifts gains ship_name +
--       ship_address (written by stripe-webhook on a paid gift checkout).
--   (e) carry the address into renewals: memberships gains ship_name +
--       ship_address, saved at checkout and read by the renewal queue path.
-- (c) the box count is webhook-only (no schema change): the webhook selects
-- only the children whose boxes were paid for.
-- Idempotent: IF NOT EXISTS / CREATE OR REPLACE throughout.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Address storage (d + e)
-- ----------------------------------------------------------------------------
alter table public.gifts
  add column if not exists ship_name text;
alter table public.gifts
  add column if not exists ship_address jsonb;
comment on column public.gifts.ship_name is
  'Shipping name captured at the paid gift checkout (box gifts); null for a digital-only gift.';
comment on column public.gifts.ship_address is
  'Shipping address JSON captured at the paid gift checkout; null for a digital-only gift.';

alter table public.memberships
  add column if not exists ship_name text;
alter table public.memberships
  add column if not exists ship_address jsonb;
comment on column public.memberships.ship_name is
  'Shipping name saved from the subscription checkout; carried into each renewal cycle so paid boxes always have a ship-to.';
comment on column public.memberships.ship_address is
  'Shipping address JSON saved from the subscription checkout; carried into each renewal cycle so paid boxes always have a ship-to.';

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

-- claim_gift(): a still-paid canceled membership still defers the gift.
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
    update public.gifts
       set claimed_by = me, claimed_at = now(), status = 'claimed',
           takeover_state = case when takeover_state = 'none'
                                 then 'offered' else takeover_state end
     where id = g.id
     returning * into g;
  end if;

  select * into mem from public.memberships where profile_id = me;
  if mem.profile_id is not null
     and public.membership_live(mem.status, mem.current_period_end) then
    return jsonb_build_object('claimed', true, 'activated', false,
      'note', 'your current membership keeps running; this gift applies when it ends, within its term');
  end if;

  insert into public.memberships
    (profile_id, status, funded_by, tier, gift_id,
     stripe_customer_id, stripe_subscription_id, current_period_end)
  values (me, 'active', 'gift', g.tier, g.id, null, null, g.ends_at)
  on conflict (profile_id) do update
    set status = 'active', funded_by = 'gift', tier = excluded.tier,
        gift_id = excluded.gift_id, stripe_customer_id = null,
        stripe_subscription_id = null,
        current_period_end = excluded.current_period_end,
        updated_at = now();
  return jsonb_build_object('claimed', true, 'activated', true,
    'tier', g.tier, 'covered_through', g.ends_at);
end;
$$;

-- gift_sweep(): deferred activation respects a canceled membership's paid period.
create or replace function public.gift_sweep()
returns table (gift_id uuid, receiver_profile uuid, receiver_email text,
               giver_name text, event text, ends_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.gifts%rowtype;
  mem public.memberships%rowtype;
begin
  perform pg_advisory_xact_lock(hashtext('bolk_gift_sweep'));

  -- 1. Deferred activations
  -- (columns alias-qualified throughout this function: ends_at is also
  -- an OUT parameter name, and plpgsql would otherwise resolve the
  -- bare word to the variable instead of the column)
  for g in
    select gf.* from public.gifts gf
     where gf.status = 'claimed' and gf.ends_at > now()
  loop
    select * into mem from public.memberships
     where profile_id = g.claimed_by;
    if mem.profile_id is not null
       and mem.funded_by = 'gift' and mem.gift_id = g.id
       and public.membership_live(mem.status, mem.current_period_end) then
      continue;  -- already the active funding source
    end if;
    if mem.profile_id is not null
       and public.membership_live(mem.status, mem.current_period_end) then
      continue;  -- her own membership still runs; keep deferring
    end if;
    insert into public.memberships
      (profile_id, status, funded_by, tier, gift_id,
       stripe_customer_id, stripe_subscription_id, current_period_end)
    values (g.claimed_by, 'active', 'gift', g.tier, g.id,
            null, null, g.ends_at)
    on conflict (profile_id) do update
      set status = 'active', funded_by = 'gift', tier = excluded.tier,
          gift_id = excluded.gift_id, stripe_customer_id = null,
          stripe_subscription_id = null,
          current_period_end = excluded.current_period_end,
          updated_at = now();
  end loop;

  -- 2. Term endings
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

-- activate_gift(): active-months cap-12.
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
  if p_amount_cents is distinct from g.amount_cents then
    raise exception 'activate_gift: amount mismatch (paid %, gift %)',
      p_amount_cents, g.amount_cents;
  end if;
  update public.gifts
     set status = 'funded',
         stripe_payment_intent_id = p_payment_intent_id,
         starts_at = now(),
         -- ACTIVE-MONTHS CAP: a gift never runs more than 12 months.
         -- (gifts.term_months is already constrained to 1/2/3/6/12;
         -- this clamp is the belt-and-braces guard at activation.)
         ends_at = now() + (greatest(1, least(g.term_months, 12))
                            || ' months')::interval
   where id = g.id;
  insert into public.meter_ledger (profile_id, kind, units, ref)
  values (g.giver_profile, 'gift', per * g.charged_months,
          'gift:' || g.id::text)
  on conflict do nothing;
end;
$$;
