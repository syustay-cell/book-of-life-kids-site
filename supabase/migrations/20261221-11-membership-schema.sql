-- ============================================================================
-- Book of Life Kids — Membership build: gifts + liquid meter + referrals
-- PREP ONLY — written 2026-12-21, NOT applied. Run AFTER the base
-- schema.sql / rls-policies.sql, sponsor 01–03, and
-- stripe-webhook-2026-12-21/memberships-tier.sql (it references
-- public.profiles, public.children, public.memberships, public.settings
-- and the base helpers is_owner() / current_user_verified() /
-- touch_updated_at()).
--
-- What this adds (Serg's settled membership-package rulings, 2026-12-21):
--   * public.gifts            — one row per GIFT purchase. A gift is ONE
--                               one-time charge for exactly the chosen
--                               term (Billing-Integrity Law): no Stripe
--                               subscription ever exists on the giver for
--                               a gift, the end date is hard, and the only
--                               continuation is the receiver's own
--                               "Continue it myself" on HER card.
--   * public.meter_ledger     — the liquid meter's auditable ledger. The
--                               meter face is just the sum of this table.
--   * public.free_month_credits — banked free months minted by claiming
--                               a full meter (claim_free_month()).
--   * public.referrals        — personal-link referrals; a referral that
--                               becomes a paying member credits the
--                               referrer's meter (credit_referral_if_
--                               pending(), called by the webhook).
--   * memberships amendments  — funded_by gains 'gift'; memberships.
--                               gift_id records WHICH gift funds a
--                               gift-funded row.
--
-- Security posture (same as the base + sponsor files):
--   * RLS ENABLED on every new table; anon gets NOTHING.
--   * gifts / meter_ledger / free_month_credits have NO client write
--     policies at all — exactly like memberships. They change only
--     through the SECURITY DEFINER functions below or service_role
--     (the Stripe webhook / create-checkout function).
--   * Every client-facing function checks current_user_verified() and
--     acts only on the CALLER's own rows.
--   * Money fields are Stripe IDs only (base-schema rule).
--
-- Idempotency: IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS
-- throughout; safe to re-run.
--
-- ⚠️ PROPOSED NUMBERS (Ari/Serg review — see RUNBOOK.md): the meter fill
-- rates are seeded in public.settings at the bottom of this file so they
-- can be changed without a code change:
--   meter_units_per_gift_month      = 1
--   meter_units_per_paying_referral = 3
--   meter_units_full                = 10   (10 units = one free month)
-- ============================================================================

-- ===========================================================================
-- 0. memberships amendments — a gift is a third way a membership is funded
-- ===========================================================================
alter table public.memberships
  drop constraint if exists memberships_funded_by_check;
alter table public.memberships
  add constraint memberships_funded_by_check
  check (funded_by in ('self','sponsor_pool','gift'));

alter table public.memberships
  add column if not exists gift_id uuid;

-- ===========================================================================
-- 1. gifts — one row per gift purchase
--
-- Lifecycle (status):
--   pending_payment  created by create-checkout (mode 'gift') when the
--                    Checkout Session is opened; nothing is owed or
--                    active yet.
--   funded           the one-time charge succeeded (webhook ->
--                    activate_gift()). The term clock runs from HERE:
--                    starts_at = paid moment, ends_at = starts_at +
--                    term_months calendar months. HARD end — claiming
--                    late never extends it.
--   claimed          the receiver claimed it in her own account
--                    (claim_gift()). If she had no active membership of
--                    her own, hers activates immediately for the rest
--                    of the term; if she DID, activation defers until
--                    her own membership lapses (gift_sweep() applies it
--                    if the term is still running).
--   completed        term ended after a claim, no takeover. The
--                    gift-funded membership row was paused by
--                    gift_sweep() (progress saved — children/progress
--                    are never touched by this system).
--   expired_unclaimed  term ended, never claimed.
--   taken_over       the receiver continued it herself: her own Stripe
--                    subscription now funds the membership
--                    (finalize_takeover()).
--   expired          the Checkout Session expired unpaid.
--   canceled         owner action (e.g. refund handled in Stripe first).
--
-- takeover_state (the receiver's continuation, tracked separately
-- because it can be in flight while status is still 'claimed'):
--   none -> offered (she has seen "Continue it myself" — set by the
--   claim flow) -> checkout_opened (continue_gift_myself() +
--   create-checkout mode 'takeover') -> completed (webhook) |
--   declined (she said no / let it lapse at term end).
--
-- Privacy: the giver NEVER sees the receiver's children or progress —
-- there is deliberately no child reference on this table beyond a
-- COUNT, and no view or function joins gifts to children/progress.
-- The receiver sees the giver's NAME only ("a gift from [name]"),
-- through my_received_gifts(); the giver's email never leaves.
-- ===========================================================================
create table if not exists public.gifts (
  id              uuid primary key default gen_random_uuid(),
  giver_profile   uuid not null references public.profiles (id) on delete cascade,
  receiver_name   text not null,        -- the mother's name, as the giver typed it (identification)
  receiver_email  text not null,        -- the claim binding: the receiver claims with THIS account email
  child_count     int  not null check (child_count >= 0 and child_count <= 12),
  box_child_names text[] not null default '{}',
    -- names of the receiving family's children who get a box, as the
    -- giver entered them — used for the itemized receipt + the claim
    -- screen. Names only; no rows in public.children are created for
    -- the giver or linked from here.
  tier            text not null check (tier in ('member','plus')),
    -- 'member' = child_count 0 (the $10 house alone); 'plus' = 1+.
  monthly_cents   int not null check (monthly_cents > 0),
    -- the calculator's monthly figure at purchase time (audit trail).
  term_months     int not null check (term_months in (1,2,3,6,12)),
  charged_months  int not null check (charged_months in (1,2,3,6,10)),
    -- months actually PAID: term 12 is charged as 10 (pay 10, get 12).
  amount_cents    int not null check (amount_cents > 0),
    -- THE one charge: monthly_cents * charged_months. Verified against
    -- the Stripe session by the webhook before activation.
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id   text,
  status          text not null default 'pending_payment'
                  check (status in ('pending_payment','funded','claimed',
                                    'completed','expired_unclaimed',
                                    'taken_over','expired','canceled')),
  starts_at       timestamptz,          -- set by activate_gift()
  ends_at         timestamptz,          -- starts_at + term_months; HARD
  claimed_by      uuid references public.profiles (id) on delete set null,
  claimed_at      timestamptz,
  takeover_state  text not null default 'none'
                  check (takeover_state in ('none','offered','checkout_opened',
                                            'completed','declined')),
  takeover_subscription_id text,        -- the RECEIVER's own subscription
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on table public.gifts is
  'One gift purchase = one row = ONE one-time Stripe charge (Billing-Integrity Law). No subscription is ever created on the giver. funded_by=''gift'' memberships point back here via memberships.gift_id.';

create index if not exists gifts_giver_idx
  on public.gifts (giver_profile, created_at desc);
create index if not exists gifts_receiver_email_idx
  on public.gifts (lower(receiver_email), status);
create index if not exists gifts_term_idx
  on public.gifts (status, ends_at);

-- memberships.gift_id FK (added after gifts exists; guarded for re-runs)
do $$
begin
  if not exists (select 1 from pg_constraint
                 where conname = 'memberships_gift_id_fkey') then
    alter table public.memberships
      add constraint memberships_gift_id_fkey
      foreign key (gift_id) references public.gifts (id) on delete set null;
  end if;
end $$;
create index if not exists memberships_gift_idx
  on public.memberships (gift_id) where gift_id is not null;

-- ===========================================================================
-- 2. meter_ledger — the liquid meter's auditable ledger
--
-- One row per movement. Balance = sum(units) per profile. Credits are
-- positive, the claim of a free month is negative (kind 'claim',
-- units = -meter_units_full at claim time). 'adjust' is owner-only
-- corrections (written by service_role / owner SQL, never by clients).
--
-- ref is the idempotency key: 'gift:<gift_id>' for gift credits,
-- 'referral:<referred_profile>' for referral credits. The partial
-- unique index below makes a webhook retry physically unable to
-- double-credit.
-- ===========================================================================
create table if not exists public.meter_ledger (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  kind       text not null check (kind in ('referral','gift','claim','adjust')),
  units      int not null check (units <> 0),
  ref        text,
  created_at timestamptz not null default now()
);

comment on table public.meter_ledger is
  'Liquid meter ledger. The meter face is sum(units) for the profile. Every row is explainable: kind + ref names the gift or referral that earned it, or the claim that spent it.';

create index if not exists meter_ledger_profile_idx
  on public.meter_ledger (profile_id, created_at);
create unique index if not exists meter_ledger_credit_once
  on public.meter_ledger (ref)
  where kind in ('referral','gift') and ref is not null;

-- The balance view. Granted to service_role ONLY (views do not inherit
-- the caller's RLS in this setup) — clients use my_meter() below, which
-- can only ever return the caller's own balance.
create or replace view public.meter_balances as
  select profile_id, coalesce(sum(units), 0)::int as units
  from public.meter_ledger
  group by profile_id;
revoke all on public.meter_balances from anon, authenticated;
grant select on public.meter_balances to service_role;

-- ===========================================================================
-- 3. free_month_credits — a banked free month, minted by claim_free_month()
--
-- state: 'banked' (hers to use) -> 'applied' (it extended a gift-funded
-- or non-Stripe membership in use_free_month()) | 'awaiting_stripe'
-- (she pays by Stripe subscription; the month is applied by adding a
-- one-time 100%-off coupon to her subscription — see RUNBOOK.md §5 for
-- the exact Stripe step, done by Ari; the credit waits here, visible
-- and auditable, until then).
-- ===========================================================================
create table if not exists public.free_month_credits (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null references public.profiles (id) on delete cascade,
  ledger_id     uuid not null references public.meter_ledger (id) on delete restrict,
  state         text not null default 'banked'
                check (state in ('banked','applied','awaiting_stripe')),
  created_at    timestamptz not null default now(),
  used_at       timestamptz
);

create index if not exists free_month_credits_profile_idx
  on public.free_month_credits (profile_id, state);

-- ===========================================================================
-- 4. referrals — personal-link referrals
--
-- The personal link carries the referrer's profile id (?ref=<uuid>).
-- The site stashes it at first visit; after the new account verifies
-- its email it calls attach_referral(), which writes the 'signed_up'
-- row. When that account first becomes a paying member, the webhook
-- calls credit_referral_if_pending(), which flips the row to 'paying'
-- and credits the referrer's meter (idempotent via the ledger ref).
-- state: 'signed_up' -> 'paying' -> 'credited'. A row is never deleted:
-- the referral history is part of the meter's audit trail.
-- ===========================================================================
create table if not exists public.referrals (
  id                uuid primary key default gen_random_uuid(),
  referrer_profile  uuid not null references public.profiles (id) on delete cascade,
  referred_profile  uuid not null unique references public.profiles (id) on delete cascade,
  referred_email    text not null,
  state             text not null default 'signed_up'
                    check (state in ('signed_up','paying','credited')),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists referrals_referrer_idx
  on public.referrals (referrer_profile, created_at);

-- ===========================================================================
-- 5. RLS + grants — anon nothing; owners read only their own rows;
--    NO client writes on gifts / meter_ledger / free_month_credits;
--    referrals are written only through attach_referral().
-- ===========================================================================
alter table public.gifts              enable row level security;
alter table public.meter_ledger       enable row level security;
alter table public.free_month_credits enable row level security;
alter table public.referrals          enable row level security;

revoke all on public.gifts, public.meter_ledger,
  public.free_month_credits, public.referrals from anon;
grant select on public.gifts, public.meter_ledger,
  public.free_month_credits, public.referrals to authenticated;

-- gifts: the giver reads gifts she gave; the receiver reads gifts
-- addressed to her account email; the owner reads all. Nobody else.
drop policy if exists gifts_select_parties_or_owner on public.gifts;
create policy gifts_select_parties_or_owner on public.gifts
  for select to authenticated
  using (public.current_user_verified()
         and (giver_profile = auth.uid()
              or public.is_owner()
              or lower(receiver_email) = lower(coalesce(
                   (select email from public.profiles where id = auth.uid()), ''))));

-- meter_ledger: strictly your own rows (owner: all, for support/audit).
drop policy if exists meter_ledger_select_own_or_owner on public.meter_ledger;
create policy meter_ledger_select_own_or_owner on public.meter_ledger
  for select to authenticated
  using (public.current_user_verified()
         and (profile_id = auth.uid() or public.is_owner()));

-- free_month_credits: strictly your own rows (owner: all).
drop policy if exists free_month_credits_select_own_or_owner on public.free_month_credits;
create policy free_month_credits_select_own_or_owner on public.free_month_credits
  for select to authenticated
  using (public.current_user_verified()
         and (profile_id = auth.uid() or public.is_owner()));

-- referrals: the referrer reads her referrals; the referred reads the
-- row about herself; the owner reads all.
drop policy if exists referrals_select_parties_or_owner on public.referrals;
create policy referrals_select_parties_or_owner on public.referrals
  for select to authenticated
  using (public.current_user_verified()
         and (referrer_profile = auth.uid()
              or referred_profile = auth.uid()
              or public.is_owner()));

-- updated_at maintenance (reuses the base schema's trigger function)
drop trigger if exists gifts_touch on public.gifts;
create trigger gifts_touch before update on public.gifts
  for each row execute function public.touch_updated_at();
drop trigger if exists referrals_touch on public.referrals;
create trigger referrals_touch before update on public.referrals
  for each row execute function public.touch_updated_at();

-- ===========================================================================
-- 6. Internal helpers (underscore-prefixed, SECURITY DEFINER, not part
--    of the client API — execute revoked from clients where they return
--    anything beyond the caller's own data)
-- ===========================================================================

-- _meter_units(profile) — the one balance computation, used everywhere.
create or replace function public._meter_units(p_profile uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(units), 0)::int
  from public.meter_ledger where profile_id = p_profile
$$;
revoke execute on function public._meter_units(uuid)
  from public, anon, authenticated;
grant execute on function public._meter_units(uuid) to service_role;

-- _meter_setting(key, fallback) — reads a numeric meter knob.
create or replace function public._meter_setting(p_key text, p_fallback int)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select (value)::int from public.settings where key = p_key),
                  p_fallback)
$$;
revoke execute on function public._meter_setting(text, int)
  from public, anon, authenticated;
grant execute on function public._meter_setting(text, int) to service_role;

-- ===========================================================================
-- 7. Client RPCs — the meter
-- ===========================================================================

-- my_meter() — the caller's meter face: current units, the full mark,
-- banked free months, and the caller's own recent ledger (audit view).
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
    'free_months_banked', (select count(*) from public.free_month_credits
                           where profile_id = me and state = 'banked'),
    'free_months_awaiting_stripe', (select count(*) from public.free_month_credits
                           where profile_id = me and state = 'awaiting_stripe'),
    'recent', coalesce((select jsonb_agg(jsonb_build_object(
                          'kind', kind, 'units', units, 'ref', ref,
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

-- claim_free_month() — the member's OWN click converts a full meter
-- into one banked free month: a -full 'claim' ledger row + a credit
-- row, atomically. Serialized per profile so a double-click (or two
-- tabs) can never mint two months from one full meter.
create or replace function public.claim_free_month()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  full_at int := public._meter_setting('meter_units_full', 10);
  bal int;
  claim_row public.meter_ledger%rowtype;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  perform pg_advisory_xact_lock(hashtext('bolk_meter_' || me::text));
  bal := public._meter_units(me);
  if bal < full_at then
    raise exception 'meter is not full yet (% of % units)', bal, full_at;
  end if;
  insert into public.meter_ledger (profile_id, kind, units, ref)
  values (me, 'claim', -full_at, 'free_month_claim')
  returning * into claim_row;
  insert into public.free_month_credits (profile_id, ledger_id)
  values (me, claim_row.id);
  return jsonb_build_object(
    'claimed', true,
    'units', public._meter_units(me),
    'free_months_banked', (select count(*) from public.free_month_credits
                           where profile_id = me and state = 'banked'));
end;
$$;
revoke execute on function public.claim_free_month() from public, anon;
grant execute on function public.claim_free_month() to authenticated;

-- use_free_month() — spend one banked credit.
--   * Gift-funded / non-Stripe membership: extends current_period_end
--     by one month right here, credit -> 'applied'.
--   * Self-paying Stripe subscriber: the month must be applied inside
--     Stripe (a one-time 100%-off coupon on her subscription) so she is
--     never double-charged or double-gifted — the credit is marked
--     'awaiting_stripe' and RUNBOOK.md §5 gives the exact apply step.
--     The credit is NOT consumed until Ari confirms the coupon is on.
--   * No active membership: the credit stays banked (her click simply
--     tells us she wants it held) — returned as state 'banked'.
create or replace function public.use_free_month()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  credit public.free_month_credits%rowtype;
  mem public.memberships%rowtype;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  perform pg_advisory_xact_lock(hashtext('bolk_meter_' || me::text));
  select * into credit from public.free_month_credits
   where profile_id = me and state = 'banked'
   order by created_at limit 1;
  if not found then
    raise exception 'no banked free month to use';
  end if;
  select * into mem from public.memberships where profile_id = me;
  if not found or mem.status <> 'active' then
    return jsonb_build_object('state', 'banked',
      'note', 'kept banked — it will apply to your next active membership');
  end if;
  if mem.stripe_subscription_id is not null and mem.funded_by = 'self' then
    update public.free_month_credits
       set state = 'awaiting_stripe' where id = credit.id;
    return jsonb_build_object('state', 'awaiting_stripe',
      'note', 'your free month is being applied to your subscription');
  end if;
  update public.memberships
     set current_period_end = coalesce(current_period_end, now())
                              + interval '1 month',
         updated_at = now()
   where profile_id = me;
  update public.free_month_credits
     set state = 'applied', used_at = now() where id = credit.id;
  return jsonb_build_object('state', 'applied',
    'current_period_end', (select current_period_end from public.memberships
                           where profile_id = me));
end;
$$;
revoke execute on function public.use_free_month() from public, anon;
grant execute on function public.use_free_month() to authenticated;

-- ===========================================================================
-- 8. Client RPCs — referrals
-- ===========================================================================

-- attach_referral(referrer) — called by a NEW account (after email
-- verification) carrying the personal-link referrer id it arrived
-- with. One row per referred account, ever; self-referral refused.
create or replace function public.attach_referral(p_referrer uuid)
returns jsonb
language plpgsql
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
  if p_referrer is null or p_referrer = me then
    return jsonb_build_object('attached', false, 'reason', 'no referrer');
  end if;
  if not exists (select 1 from public.profiles where id = p_referrer) then
    return jsonb_build_object('attached', false, 'reason', 'no referrer');
  end if;
  select email into my_email from public.profiles where id = me;
  insert into public.referrals (referrer_profile, referred_profile, referred_email)
  values (p_referrer, me, my_email)
  on conflict (referred_profile) do nothing;
  return jsonb_build_object('attached',
    exists (select 1 from public.referrals
            where referred_profile = me and referrer_profile = p_referrer));
end;
$$;
revoke execute on function public.attach_referral(uuid) from public, anon;
grant execute on function public.attach_referral(uuid) to authenticated;

-- credit_referral_if_pending(profile) — SERVICE_ROLE ONLY (the webhook
-- calls it after a membership upsert): if this profile arrived by
-- referral and just became a paying member for the first time, flip
-- the referral to 'credited' and credit the referrer's meter. The
-- ledger's unique ref makes retries harmless.
create or replace function public.credit_referral_if_pending(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.referrals%rowtype;
  per int := public._meter_setting('meter_units_per_paying_referral', 3);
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

-- ===========================================================================
-- 9. Client RPCs — gifts: the giver's list, the receiver's list, claim,
--    and "Continue it myself"
-- ===========================================================================

-- my_given_gifts() — the giver's "Gifts you've given": her own purchase
-- records (receiver NAME + term + status). Never the receiver's
-- children, progress, or account state — those columns do not exist
-- here and the function returns nothing else.
create or replace function public.my_given_gifts()
returns table (gift_id uuid, receiver_name text, child_count int,
               tier text, term_months int, amount_cents int,
               status text, starts_at timestamptz, ends_at timestamptz,
               created_at timestamptz)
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
    select g.id, g.receiver_name, g.child_count, g.tier, g.term_months,
           g.amount_cents, g.status, g.starts_at, g.ends_at, g.created_at
    from public.gifts g
    where g.giver_profile = me
    order by g.created_at desc;
end;
$$;
revoke execute on function public.my_given_gifts() from public, anon;
grant execute on function public.my_given_gifts() to authenticated;

-- my_received_gifts() — what is waiting for / covering the caller:
-- gifts addressed to her account email. Shows the GIVER'S NAME (the
-- spec's "a gift from [name]") and the term — never the giver's email.
create or replace function public.my_received_gifts()
returns table (gift_id uuid, giver_name text, child_count int,
               box_child_names text[], tier text, term_months int,
               status text, takeover_state text,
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
           coalesce(p.display_name, 'A friend'),
           g.child_count, g.box_child_names, g.tier, g.term_months,
           g.status, g.takeover_state, g.starts_at, g.ends_at,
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

-- claim_gift(gift) — the receiver claims in HER OWN account.
-- Binding: the gift's receiver_email must equal her account email
-- (the mother's NAME on the gift is how she recognises it; the email
-- is what proves it is hers — see RUNBOOK.md §6, design note).
-- Effects:
--   * claimed_by / claimed_at stamped; takeover offered.
--   * If she has NO active membership of her own: hers activates NOW
--     for the remainder of the term (funded_by 'gift', gift_id set,
--     current_period_end = the gift's HARD ends_at, no Stripe ids).
--   * If she HAS an active membership: the gift stays 'claimed' and
--     gift_sweep() activates it if her own membership lapses while
--     the term still runs. Her existing membership is never clobbered.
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
  if mem.profile_id is not null and mem.status = 'active' then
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
revoke execute on function public.claim_gift(uuid) from public, anon;
grant execute on function public.claim_gift(uuid) to authenticated;

-- continue_gift_myself(gift) — "Continue it myself": HER click, on a
-- gift SHE claimed. This function only records the intent and returns
-- what create-checkout (mode 'takeover') needs; the subscription
-- itself is created by Stripe Checkout on HER card, and the webhook's
-- finalize_takeover() completes the state. Billing switch design:
-- the takeover checkout is created with trial_end = the gift's
-- ends_at, so her first charge lands exactly when the gift term ends
-- — seamless, never double-charged (see create-checkout/index.ts).
create or replace function public.continue_gift_myself(p_gift uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  g public.gifts%rowtype;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  select * into g from public.gifts where id = p_gift for update;
  if not found then
    raise exception 'gift not found';
  end if;
  if g.claimed_by is distinct from me then
    raise exception 'only the receiver who claimed this gift can continue it';
  end if;
  if g.status not in ('claimed','completed') then
    raise exception 'this gift cannot be continued now (status %)', g.status;
  end if;
  if g.takeover_state = 'completed' then
    raise exception 'this gift was already continued';
  end if;
  update public.gifts set takeover_state = 'checkout_opened' where id = g.id;
  return jsonb_build_object(
    'gift_id', g.id,
    'child_count', g.child_count,
    'box_child_names', g.box_child_names,
    'tier', g.tier,
    'trial_end', case when g.ends_at > now()
                      then extract(epoch from g.ends_at)::bigint end);
end;
$$;
revoke execute on function public.continue_gift_myself(uuid) from public, anon;
grant execute on function public.continue_gift_myself(uuid) to authenticated;

-- ===========================================================================
-- 10. service_role functions — webhook + sweep (never client-callable)
-- ===========================================================================

-- activate_gift(session, payment_intent, amount) — called by the
-- webhook on checkout.session.completed for kind='gift'. Verifies the
-- paid amount equals the recorded gift amount (Billing-Integrity Law:
-- activate exactly what was charged, nothing else), starts the term,
-- and credits the GIVER's meter for the months purchased. Fully
-- idempotent: a Stripe retry finds status <> 'pending_payment' and
-- returns without touching anything.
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
         ends_at = now() + (g.term_months || ' months')::interval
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

-- expire_gift_checkout(session) — the Checkout Session died unpaid:
-- the gift never existed as far as anyone's membership is concerned.
create or replace function public.expire_gift_checkout(p_checkout_session_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.gifts set status = 'expired'
   where stripe_checkout_session_id = p_checkout_session_id
     and status = 'pending_payment';
end;
$$;
revoke execute on function public.expire_gift_checkout(text)
  from public, anon, authenticated;
grant execute on function public.expire_gift_checkout(text) to service_role;

-- finalize_takeover(gift, subscription) — called by the webhook when a
-- takeover checkout completes, AFTER the normal membership upsert has
-- pointed the receiver's row at her own new subscription.
create or replace function public.finalize_takeover(
  p_gift uuid, p_subscription_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.gifts
     set status = 'taken_over', takeover_state = 'completed',
         takeover_subscription_id = p_subscription_id
   where id = p_gift and status in ('claimed','completed');
end;
$$;
revoke execute on function public.finalize_takeover(uuid, text)
  from public, anon, authenticated;
grant execute on function public.finalize_takeover(uuid, text)
  to service_role;

-- gift_sweep() — the daily gift job's database half (runner: cron /
-- service_role, like run_daily_sponsor_release). It:
--   1. Activates DEFERRED claimed gifts whose receiver's own
--      membership has lapsed while the gift term still runs.
--   2. Ends terms: a 'funded' gift past ends_at -> 'expired_unclaimed';
--      a 'claimed' gift past ends_at -> 'completed'; in both cases a
--      still gift-funded membership row is PAUSED (status ->
--      'canceled', funded_by/gift_id cleared of Stripe ids — there are
--      none — progress and children untouched, so everything is saved
--      for her return). Takeover-completed gifts are never touched.
--   3. Returns the heads-up list: gifts ending within 7 days (claimed,
--      no takeover yet) and gifts that ended in this run — the runner
--      emails the receivers ("gentle heads-up", sponsor-lane wording
--      rules apply: a purchase, never a donation). This function sends
--      nothing itself.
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
    if mem.profile_id is not null and mem.status = 'active'
       and mem.funded_by = 'gift' and mem.gift_id = g.id then
      continue;  -- already the active funding source
    end if;
    if mem.profile_id is not null and mem.status = 'active' then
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
revoke execute on function public.gift_sweep()
  from public, anon, authenticated;
grant execute on function public.gift_sweep() to service_role;

-- ===========================================================================
-- 11. settings — the meter knobs
-- ⚠️ PROPOSED VALUES (Ari/Serg review before go-live — RUNBOOK.md §2):
-- Serg settled THAT the meter fills from referrals + gifts and that a
-- full meter = one free month; he has NOT set the fill rates. These
-- seeds are deliberately conservative. Change the setting, not the code.
-- ===========================================================================
insert into public.settings (key, value, description) values
  ('meter_units_per_gift_month', '1'::jsonb,
   'PROPOSED (Ari/Serg review): liquid-meter units credited to the GIVER per month of gift purchased.'),
  ('meter_units_per_paying_referral', '3'::jsonb,
   'PROPOSED (Ari/Serg review): liquid-meter units credited to the referrer when a referred account becomes a paying member.'),
  ('meter_units_full', '10'::jsonb,
   'PROPOSED (Ari/Serg review): units that fill the liquid meter = one free month, claimed by the member''s own click.')
on conflict (key) do nothing;
