-- ============================================================================
-- Gift stacking (2026-12-23). Run AFTER 20261223-01-webhook-followups.sql.
-- Serg's ruling (2026-12-22): gifts to one family run end to end. The second
-- starts when the first ends, so every paid month is received. Each gift is
-- at most 12 months (gifts.term_months); stacked gifts have no total limit.
--
-- activate_gift() is NOT redefined: a trigger sets the dates, so this file
-- and 20261222-05 (Meter Plan) can run in either order. Safe to re-run.
-- ============================================================================

-- 1. Dates. When a gift is paid, it starts now, or when the last gift
--    already waiting for or covering the same family ends.
create or replace function public._gift_stack_dates()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  last_end timestamptz;
begin
  -- Two gifts paid at the same moment must queue, not both start now.
  perform pg_advisory_xact_lock(
    hashtext('bolk_gift_stack_' || lower(new.receiver_email)));
  select max(gf.ends_at) into last_end from public.gifts gf
   where lower(gf.receiver_email) = lower(new.receiver_email)
     and gf.id <> new.id
     and gf.status in ('funded','claimed')
     and gf.ends_at > now();
  new.starts_at := coalesce(last_end, now());
  new.ends_at := new.starts_at + (new.term_months || ' months')::interval;
  return new;
end;
$$;
revoke execute on function public._gift_stack_dates()
  from public, anon, authenticated;

drop trigger if exists gifts_stack_dates on public.gifts;
create trigger gifts_stack_dates
  before update of status on public.gifts
  for each row
  when (old.status = 'pending_payment' and new.status = 'funded')
  execute function public._gift_stack_dates();

-- 2. gift_start_due(): put each claimed gift on its family's membership when
--    its turn comes. The next gift takes over up to an hour early, so access
--    never drops between two gifts. A family's own active plan, or any other
--    membership still running, is never replaced: the WHERE is checked on the
--    row itself, so a webhook writing at the same moment is safe.
create or replace function public.gift_start_due(p_profile uuid default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('bolk_gift_sweep'));
  insert into public.memberships as m
    (profile_id, status, funded_by, tier, gift_id,
     stripe_customer_id, stripe_subscription_id, current_period_end)
  select distinct on (gf.claimed_by)
         gf.claimed_by, 'active', 'gift', gf.tier, gf.id, null, null, gf.ends_at
    from public.gifts gf
   where gf.status = 'claimed' and gf.claimed_by is not null
     and gf.starts_at <= now() + interval '1 hour' and gf.ends_at > now()
     and (p_profile is null or gf.claimed_by = p_profile)
   order by gf.claimed_by, gf.starts_at desc
  on conflict (profile_id) do update
    set status = 'active', funded_by = 'gift', tier = excluded.tier,
        gift_id = excluded.gift_id, stripe_customer_id = null,
        stripe_subscription_id = null,
        current_period_end = excluded.current_period_end,
        updated_at = now()
  where not (m.status = 'active' and m.funded_by = 'self')
    and (not public.membership_live(m.status, m.current_period_end)
         or (m.funded_by = 'gift' and m.gift_id is distinct from excluded.gift_id
             and m.current_period_end <= now() + interval '1 hour'));
end;
$$;
revoke execute on function public.gift_start_due(uuid)
  from public, anon, authenticated;
grant execute on function public.gift_start_due(uuid) to service_role;

-- 3. claim_gift(): claim now; the gift starts when its turn comes.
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

  perform public.gift_start_due(me);
  if exists (select 1 from public.memberships m
             where m.profile_id = me and m.funded_by = 'gift' and m.gift_id = g.id
               and public.membership_live(m.status, m.current_period_end)) then
    return jsonb_build_object('claimed', true, 'activated', true,
      'tier', g.tier, 'covered_through', g.ends_at);
  end if;
  if g.starts_at > now() then
    return jsonb_build_object('claimed', true, 'activated', false,
      'starts_at', g.starts_at,
      'note', 'this gift starts when your other gift ends');
  end if;
  return jsonb_build_object('claimed', true, 'activated', false,
    'note', 'your current membership keeps running; this gift applies when it ends, within its term');
end;
$$;

-- 4. continue_gift_myself(): her own plan starts after ALL her gifts, so a
--    waiting gift is never lost and she is never charged for a gifted month.
create or replace function public.continue_gift_myself(p_gift uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  g public.gifts%rowtype;
  covered timestamptz;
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
  select max(gf.ends_at) into covered from public.gifts gf
   where gf.status in ('funded','claimed') and gf.ends_at > now()
     and (gf.claimed_by = me
          or (gf.claimed_by is null and lower(gf.receiver_email) =
                (select lower(p.email) from public.profiles p where p.id = me)));
  -- Stripe allows at most 730 days before a first charge.
  if covered > now() + interval '730 days' then
    raise exception 'your gifts cover you through %; you can continue on your own card closer to that date',
      to_char(covered, 'FMMonth FMDD, YYYY');
  end if;
  update public.gifts set takeover_state = 'checkout_opened' where id = g.id;
  return jsonb_build_object(
    'gift_id', g.id,
    'child_count', g.child_count,
    'box_child_names', g.box_child_names,
    'tier', g.tier,
    'trial_end', extract(epoch from covered)::bigint);
end;
$$;

-- 5. gift_sweep(): starts gifts through gift_start_due(), and sends no
--    "ending soon" notice when another gift follows.
create or replace function public.gift_sweep()
returns table (gift_id uuid, receiver_profile uuid, receiver_email text,
               giver_name text, event text, ends_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  g public.gifts%rowtype;
begin
  perform public.gift_start_due();

  -- Term endings. (Columns are alias-qualified: gift_id and ends_at are
  -- also OUT parameter names.)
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

  -- Heads-up: ending within 7 days, claimed, no takeover, nothing after it.
  for g in
    select gf.* from public.gifts gf
     where gf.status = 'claimed' and gf.takeover_state <> 'completed'
       and gf.ends_at > now() and gf.ends_at <= now() + interval '7 days'
       and not exists (select 1 from public.gifts nx
                        where lower(nx.receiver_email) = lower(gf.receiver_email)
                          and nx.status in ('funded','claimed')
                          and nx.ends_at > gf.ends_at)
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

-- 6. Nothing else runs on its own when a gift's turn comes, so schedule it.
--    Scheduling under an existing name replaces that job.
create extension if not exists pg_cron;
select cron.schedule(
  'bolk-gift-start-due',
  '*/15 * * * *',
  'select public.gift_start_due()'
);
