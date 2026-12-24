-- ============================================================================
-- Book of Life Kids — Meter Plan, SLICE 2 amendment: SHARE ROW
-- Written 2026-12-22 (Serg's WhatsApp spec, 6:14 PM).
-- Run AFTER 20261221-11-membership-schema.sql and
-- 20261222-05-meter-plan-slice1.sql. Idempotent: safe to re-run.
--
-- Share row rules:
--   * Server-side rotation per account per channel (share_rotation):
--     every tap serves the NEXT variant; never the same variant
--     back-to-back from one account.
--   * WhatsApp: +1 drop on her "I sent it" confirmation, ledger-locked
--     once (ref 'share:whatsapp:<profile>').
--   * Facebook / Instagram: tapping records a pending intent; +1 drop
--     pays when the FIRST referred signup lands after that intent
--     (attach_referral does the payout; ref 'share:<channel>:<profile>').
--   * Free drops (share + signup) are capped lifetime at 9.
--   * Google: no drops, no templates; button held — no real BOLK Google
--     review page exists, so no URL is invented here.
-- ============================================================================

-- ============================================================================
-- 1. meter_ledger — kind 'share' + unique ref lock
-- ============================================================================
alter table public.meter_ledger
  drop constraint if exists meter_ledger_kind_check;
alter table public.meter_ledger
  add constraint meter_ledger_kind_check
  check (kind in ('referral','referral_signup','gift','claim','adjust','share'));

drop index if exists public.meter_ledger_credit_once;
create unique index if not exists meter_ledger_credit_once
  on public.meter_ledger (ref)
  where kind in ('referral','referral_signup','gift','share') and ref is not null;

-- ============================================================================
-- 2. settings — share knobs + free-drops cap
-- ============================================================================
insert into public.settings (key, value, description) values
  ('meter_units_per_share', '1'::jsonb,
   'Meter Plan: drops credited for one share (WhatsApp on her word; Facebook/Instagram when the first referred signup lands after a share intent).'),
  ('meter_free_drops_cap', '9'::jsonb,
   'Meter Plan: lifetime cap on free drops (share buttons + signup drops).')
on conflict (key) do nothing;

-- ============================================================================
-- 3. share_intents + share_rotation
-- ============================================================================
create table if not exists public.share_intents (
  profile_id  uuid not null references public.profiles (id) on delete cascade,
  channel     text not null check (channel in ('whatsapp','facebook','instagram')),
  created_at  timestamptz not null default now(),
  paid_at     timestamptz,
  primary key (profile_id, channel)
);
comment on table public.share_intents is
  'Pending Facebook/Instagram share intents. The drop pays when the first referred signup lands after the intent (attach_referral), once per channel per account.';

create table if not exists public.share_rotation (
  profile_id     uuid not null references public.profiles (id) on delete cascade,
  channel        text not null check (channel in ('whatsapp','facebook','instagram')),
  last_index     int not null default 0,
  variant_count  int not null default 1,
  updated_at     timestamptz not null default now(),
  primary key (profile_id, channel)
);
comment on table public.share_rotation is
  'Server-side share variant rotation position per account per channel. share_advance() moves it; the next tap always serves a different variant.';

alter table public.share_intents  enable row level security;
alter table public.share_rotation enable row level security;
revoke all on public.share_intents, public.share_rotation from anon, authenticated;

drop trigger if exists share_intents_touch on public.share_intents;
create trigger share_intents_touch before update on public.share_intents
  for each row execute function public.touch_updated_at();
drop trigger if exists share_rotation_touch on public.share_rotation;
create trigger share_rotation_touch before update on public.share_rotation
  for each row execute function public.touch_updated_at();

-- ============================================================================
-- 4. internal helper — free drops used (share + signup)
-- ============================================================================
create or replace function public._free_drops_used(p_profile uuid)
returns int
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(sum(units), 0)::int
  from public.meter_ledger
  where profile_id = p_profile
    and kind in ('referral_signup','share')
    and units > 0
$$;
revoke execute on function public._free_drops_used(uuid)
  from public, anon, authenticated;
grant execute on function public._free_drops_used(uuid) to service_role;

-- ============================================================================
-- 5. client RPCs — share row state, rotation, intents, WhatsApp confirm
-- ============================================================================

-- my_share_state(counts) — next variant index + button state per channel.
-- counts: {"whatsapp":5,"facebook":4,"instagram":4} (from the variants file).
create or replace function public.my_share_state(p_counts jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  wc int := greatest(1, least(50, coalesce((p_counts->>'whatsapp')::int, 5)));
  fc int := greatest(1, least(50, coalesce((p_counts->>'facebook')::int, 4)));
  ic int := greatest(1, least(50, coalesce((p_counts->>'instagram')::int, 4)));
  function_state text;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  return jsonb_build_object(
    'next', jsonb_build_object(
      'whatsapp', coalesce((select ((last_index + 1) % wc)
                            from public.share_rotation
                            where profile_id = me and channel = 'whatsapp'), 0),
      'facebook', coalesce((select ((last_index + 1) % fc)
                            from public.share_rotation
                            where profile_id = me and channel = 'facebook'), 0),
      'instagram', coalesce((select ((last_index + 1) % ic)
                             from public.share_rotation
                             where profile_id = me and channel = 'instagram'), 0)),
    'states', jsonb_build_object(
      'whatsapp', case
        when exists (select 1 from public.meter_ledger
                     where profile_id = me
                       and ref = 'share:whatsapp:' || me::text) then 'done'
        else 'open' end,
      'facebook', case
        when exists (select 1 from public.meter_ledger
                     where profile_id = me
                       and ref = 'share:facebook:' || me::text) then 'done'
        when exists (select 1 from public.share_intents
                     where profile_id = me and channel = 'facebook'
                       and paid_at is not null) then 'done'
        when exists (select 1 from public.share_intents
                     where profile_id = me and channel = 'facebook') then 'waiting'
        else 'open' end,
      'instagram', case
        when exists (select 1 from public.meter_ledger
                     where profile_id = me
                       and ref = 'share:instagram:' || me::text) then 'done'
        when exists (select 1 from public.share_intents
                     where profile_id = me and channel = 'instagram'
                       and paid_at is not null) then 'done'
        when exists (select 1 from public.share_intents
                     where profile_id = me and channel = 'instagram') then 'waiting'
        else 'open' end)
  );
end;
$$;
revoke execute on function public.my_share_state(jsonb) from public, anon;
grant execute on function public.my_share_state(jsonb) to authenticated;

-- share_advance(channel, count) — move the rotation to the variant that
-- was just served and return the NEXT index for the following tap.
-- Serialized per account+channel so two tabs cannot consume the same step.
create or replace function public.share_advance(p_channel text, p_count int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  v_last int;
  v_served int;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  if p_channel not in ('whatsapp','facebook','instagram') then
    raise exception 'unknown share channel';
  end if;
  if p_count is null or p_count < 1 or p_count > 50 then
    raise exception 'bad variant count';
  end if;
  perform pg_advisory_xact_lock(hashtext('bolk_share_' || me::text || '_' || p_channel));
  select last_index into v_last
    from public.share_rotation
   where profile_id = me and channel = p_channel;
  if found then
    v_served := (v_last + 1) % p_count;
  else
    v_served := 0;
  end if;
  insert into public.share_rotation (profile_id, channel, last_index, variant_count)
  values (me, p_channel, v_served, p_count)
  on conflict (profile_id, channel) do update
    set last_index = excluded.last_index,
        variant_count = excluded.variant_count,
        updated_at = now();
  return jsonb_build_object(
    'served_index', v_served,
    'next_index', (v_served + 1) % p_count);
end;
$$;
revoke execute on function public.share_advance(text, int) from public, anon;
grant execute on function public.share_advance(text, int) to authenticated;

-- share_record_intent(channel) — Facebook/Instagram tap: record the
-- pending share intent; the drop pays when the first referred signup
-- lands after it. Re-tap keeps the original intent (on conflict do nothing).
create or replace function public.share_record_intent(p_channel text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  v_paid timestamptz;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  if p_channel not in ('facebook','instagram') then
    raise exception 'share_record_intent is only for facebook and instagram';
  end if;
  insert into public.share_intents (profile_id, channel)
  values (me, p_channel)
  on conflict (profile_id, channel) do nothing;
  select paid_at into v_paid from public.share_intents
   where profile_id = me and channel = p_channel;
  if exists (select 1 from public.meter_ledger
             where profile_id = me and ref = 'share:' || p_channel || ':' || me::text)
     or v_paid is not null then
    return jsonb_build_object('state', 'done');
  end if;
  return jsonb_build_object('state', 'waiting');
end;
$$;
revoke execute on function public.share_record_intent(text) from public, anon;
grant execute on function public.share_record_intent(text) to authenticated;

-- share_confirm_whatsapp() — her "I sent it" word. Credits +1 once per
-- account, ledger-locked by the unique ref. Respects the free-drops cap.
create or replace function public.share_confirm_whatsapp()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  per int := public._meter_setting('meter_units_per_share', 1);
  cap int := public._meter_setting('meter_free_drops_cap', 9);
begin
  if me is null or not public.current_user_verified() then
    raise exception 'a verified account is required';
  end if;
  perform pg_advisory_xact_lock(hashtext('bolk_share_whatsapp_' || me::text));
  if exists (select 1 from public.meter_ledger
             where profile_id = me and ref = 'share:whatsapp:' || me::text) then
    return jsonb_build_object('credited', false, 'already', true,
                              'units', public._meter_units(me));
  end if;
  if public._free_drops_used(me) >= cap then
    return jsonb_build_object('credited', false, 'reason', 'free drops cap reached',
                              'units', public._meter_units(me));
  end if;
  insert into public.meter_ledger (profile_id, kind, units, ref)
  values (me, 'share', per, 'share:whatsapp:' || me::text)
  on conflict do nothing;
  return jsonb_build_object('credited', true, 'already', false,
                            'units', public._meter_units(me));
end;
$$;
revoke execute on function public.share_confirm_whatsapp() from public, anon;
grant execute on function public.share_confirm_whatsapp() to authenticated;

-- ============================================================================
-- 6. attach_referral(referrer) — plus share-intent payout on the FIRST
--    referred signup after a pending Facebook/Instagram intent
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
  pay_per int := public._meter_setting('meter_units_per_paying_referral', 4);
  share_per int := public._meter_setting('meter_units_per_share', 1);
  free_cap int := public._meter_setting('meter_free_drops_cap', 9);
  signup_used int;
  v_channels text[];
  v_ch text;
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
    if signup_used < signup_cap
       and public._free_drops_used(p_referrer) < free_cap then
      insert into public.meter_ledger (profile_id, kind, units, ref)
      values (p_referrer, 'referral_signup', signup_per,
              'referral_signup:' || me::text)
      on conflict do nothing;
    end if;
    -- Share drops: the first referred signup after a pending Facebook or
    -- Instagram share intent pays that channel once.
    select coalesce(array_agg(channel), '{}') into v_channels
      from public.share_intents
     where profile_id = p_referrer and paid_at is null
       and created_at <= now();
    foreach v_ch in array v_channels loop
      if public._free_drops_used(p_referrer) < free_cap then
        insert into public.meter_ledger (profile_id, kind, units, ref)
        values (p_referrer, 'share', share_per,
                'share:' || v_ch || ':' || p_referrer::text)
        on conflict do nothing;
      end if;
      update public.share_intents set paid_at = now()
       where profile_id = p_referrer and channel = v_ch and paid_at is null;
    end loop;
    -- Claude's amendment: if the friend is ALREADY a paying self-funded
    -- member at attach time, credit the paying drop now.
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
