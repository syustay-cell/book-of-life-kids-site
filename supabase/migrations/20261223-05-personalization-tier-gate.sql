-- ===========================================================================
-- 20261223-05 — F1 TIER GATE (Code Detective sweep 1, HIGH, small)
-- Runs after main's 20261223-04-digital-grants.sql; does not collide with
-- 20261222-03-grant-mopup.sql or delivery-ui's 20261223-03-child-removal-soft.sql.
-- ===========================================================================
-- Rule (Serg, 2026-12-22): full-book generation must NEVER queue for a
-- $10 Member cycle. The $15 one-time BOOK arm is NOT gated — a bought
-- book belongs to its buyer, whatever her membership tier.
--
-- What this file does:
--   1. CREATE OR REPLACE queue_personalization_job() (same signature as
--      20261222-01, which is already applied — never edit that file).
--      A MEMBERSHIP cycle is a call with p_tier set ('member' or 'plus').
--      When p_tier is not null and not 'plus', the function raises
--      42501 (insufficient_privilege) UNLESS the profile's role is
--      'owner' (owner by role).
--   2. The one-time book arm calls with p_tier = null (stripe-webhook
--      recordBookJob): a NULL tier is not a membership cycle, so the
--      gate does not apply.
--   3. An already-existing job for the cycle is returned as before
--      (idempotent: webhook retries stay no-ops and are never refused).
--
-- HARD REQUIREMENT for the future automated runner:
--   Before claiming a queued job, the runner MUST re-check this same
--   gate: a membership cycle (cycle tier 'member' or 'plus') is runnable
--   only when tier = 'plus' OR the profile role = 'owner'. A cycle with
--   tier NULL is the one-time book arm and is runnable. A runner that
--   skips this check would let an old/queued member cycle generate full
--   books.
--
-- Status: CANDIDATE — goes to Claude's check before it is applied live.
-- ===========================================================================

create or replace function public.queue_personalization_job(
  p_cycle_id text, p_profile_id uuid, p_tier text, p_source text,
  p_stripe_ref text, p_ship_name text, p_ship_address jsonb,
  p_payload jsonb, p_books jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job uuid;
  b jsonb;
begin
  select id into v_job from public.personalization_jobs
   where cycle_id = p_cycle_id;
  if v_job is not null then
    return v_job;  -- already queued/running/finished: never twice
  end if;

  -- F1 TIER GATE — a membership cycle queues full books only for
  -- Member Plus, or the owner by role. NULL tier = one-time book arm.
  if p_tier is not null and p_tier <> 'plus' then
    if not exists (
      select 1 from public.profiles
       where id = p_profile_id and role = 'owner'
    ) then
      raise exception
        'F1 tier gate: full-book generation requires Member Plus (or owner by role); membership cycle tier is %', p_tier
        using errcode = '42501';
    end if;
  end if;

  insert into public.personalization_cycles
    (cycle_id, profile_id, tier, source, stripe_ref,
     overall_status, ship_name, ship_address)
  values (p_cycle_id, p_profile_id, p_tier, p_source, p_stripe_ref,
          'generating', p_ship_name, p_ship_address)
  on conflict (cycle_id) do update
    set overall_status = 'generating', last_error = null
    where public.personalization_cycles.overall_status = 'invocation_failed';

  insert into public.personalization_jobs (cycle_id, profile_id, payload)
  values (p_cycle_id, p_profile_id, p_payload)
  returning id into v_job;

  for b in select * from jsonb_array_elements(coalesce(p_books, '[]'::jsonb))
  loop
    insert into public.personalized_books
      (cycle_id, profile_id, child_id, child_name, book_slug,
       storage_path, status, job_id)
    values (p_cycle_id, p_profile_id, (b->>'child_id')::uuid,
            b->>'child_name', b->>'book_slug', b->>'storage_path',
            'generating', v_job)
    on conflict (cycle_id, child_id, book_slug) do nothing;
  end loop;
  return v_job;
end;
$$;
revoke execute on function public.queue_personalization_job(
  text, uuid, text, text, text, text, jsonb, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function public.queue_personalization_job(
  text, uuid, text, text, text, text, jsonb, jsonb, jsonb)
  to service_role;
