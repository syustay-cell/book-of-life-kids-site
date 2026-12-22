-- ============================================================================
-- Book of Life Kids — Order-time personalization: DELIVERY data model
-- STAGED ONLY — written 2026-12-22, NOT applied. Deploy per RUNBOOK.md in
-- this folder, and only after the deploy gate in INTERFACE.md opens
-- (generator landed + the end-to-end test order planned jointly).
--
-- Run AFTER: base schema.sql / rls-policies.sql (supabase-build-2026-12-19),
-- sponsor 01–03, stripe-webhook-2026-12-21/memberships-tier.sql, and the
-- membership build (membership-build-2026-12-21/schema.sql). It references
-- public.profiles, public.children, public.memberships and the base
-- helpers is_owner() / current_user_verified() / touch_updated_at().
--
-- AS-BUILT INVOCATION MODEL (reconciled 2026-12-22 with the generator's
-- BUILD-NOTE): the generator is a Python CLI (generate.py) that runs in
-- OUR workspace — there is no cloud endpoint and the webhook never
-- calls it. Instead:
--   * stripe-webhook v4 RECORDS the invocation as a row in
--     public.personalization_jobs (status 'queued'), whose payload is
--     stored EXACTLY in the generator's input shape (family payload:
--     {order_id, children:[{child_id, child_name, birthdate, lane,
--     birth_parsha, book_id}]});
--   * a RUNNER on our side (scheduled job, RUNBOOK.md) claims queued
--     rows, runs generate.py, uploads each PDF to the contract bucket
--     path, ingests the run's result.json + manifest.csv + verify.json
--     into the delivery records below, and marks the job done/partial/
--     failed. Books land 'held_for_review'; the Detective gate flips
--     them to 'released'.
--
-- What this adds:
--   * public.personalization_cycles — one row per order/cycle (the
--     idempotency key IS the cycle id: the Stripe invoice id for a
--     subscription cycle, the Checkout Session id for a one-time paid
--     family order). Carries the cycle-level half of the generator's
--     RESULT RECORD.
--   * public.personalization_jobs — the invocation queue (above).
--   * public.personalized_books — one row per generated book, keyed by
--     (cycle_id, child_id, book_slug) — the contract's per-book
--     idempotency key (book_slug IS the generator's book_id, e.g.
--     'vayechi-5-12'). A book is born 'generating', lands
--     'held_for_review' (the Detective gate), and becomes visible to
--     its family ONLY when flipped to 'released'. 'failed' carries a
--     named failure_reason (validation / source package / render —
--     the generator's classes, passed through verbatim; the runner
--     adds 'storage: …' for its own upload failures).
--
-- Security posture (same as the base + membership files):
--   * RLS ENABLED on every table; anon gets NOTHING.
--   * NO client write policies at all — exactly like memberships and
--     gifts. Rows change only through the SECURITY DEFINER functions
--     below or service_role (the webhook, the runner).
--   * personalization_jobs is an OPERATIONS table: no client grants
--     at all, not even select. The family never sees the queue.
--   * A family reads ONLY its own RELEASED books. Held, generating
--     and failed rows are invisible to clients — not filtered in the
--     UI, invisible at the database. The owner reads all (Detective /
--     support), matching the house pattern.
--   * The Detective gate (held_for_review -> released) is a
--     service_role-only function. The generator can NEVER release a
--     book: record_book_result() coerces any non-failed result to
--     'held_for_review', even if a payload claims 'released'.
--
-- ============================================================================
-- 0. PREREQUISITE FINDING — children birthdate + birth Parsha columns
--
-- CHECKED 2026-12-22 against the live schema sources: the base schema
-- (supabase-build-2026-12-19/schema.sql, lines 82–89) ALREADY gives
-- public.children:
--     birth_date         date     -- Gregorian, as the parent entered it
--     born_after_sunset  boolean  -- the sunset flip for the Hebrew date
--     birth_parsha       text     -- "Parsha of the child's birth week"
-- so NO additive birthdate column is needed. The guarded no-op ALTERs
-- below only protect a database that somehow predates the base schema.
--
-- ⚠️ THE ONE GAP (flagged for deploy time; NOT fixed in this pass and
-- NOT a dependency of this build): the live add-child insert in
-- bolk-auth.js writes birth_date + born_after_sunset + hebrew_date_text
-- but does NOT write birth_parsha, so the stored column is unpopulated
-- today. This system does not depend on it: stripe-webhook v4 computes
-- the birth Parsha itself from (birth_date, born_after_sunset),
-- mirroring the site's finder (see stripe-webhook-v4/index.ts), and
-- the generator passes it through verbatim. IF the stored column is
-- ever wanted populated (the account panel already tries to display
-- it), the write belongs in the add-child insert in bolk-auth.js,
-- computed by the same finder — a one-line client change to make when
-- this deploys, deliberately not made in this pass.
-- ===========================================================================
alter table public.children
  add column if not exists birth_date date;
alter table public.children
  add column if not exists born_after_sunset boolean not null default false;
alter table public.children
  add column if not exists birth_parsha text;

-- ===========================================================================
-- 1. personalization_cycles — one row per order / subscription cycle
--
-- overall_status is DERIVED from the cycle's books by
-- _personalization_cycle_rollup() (single source of truth); the
-- generator's own claimed cycle status is kept verbatim alongside it
-- (generator_overall_status) because the contract's RESULT RECORD
-- includes it — it is evidence, never the gate.
--   generating        books are queued/generating, or some still are
--   held_for_review   generation finished; books wait for the Detective
--   released          every book released
--   partial           some books released, the rest held or failed
--   failed            every book failed (or the cycle never queued —
--                     see invocation_failed)
--   invocation_failed the webhook could not even QUEUE the cycle
--                     (no generatable children, or the queue write
--                     itself failed upstream and was re-recorded).
--                     Logged with last_error; queue_personalization_
--                     job() for the same cycle id revives the row —
--                     that is the retry path (Stripe event retries
--                     re-enter the webhook branch).
-- ship_name / ship_address snapshot the order's delivery details from
-- Stripe at trigger time (checkout customer/shipping details) so the
-- printer-facing manifest (name/address only) never has to reach back
-- into Stripe. Null for digital-only cycles.
-- ===========================================================================
create table if not exists public.personalization_cycles (
  cycle_id              text primary key,
    -- the idempotency key: Stripe invoice id (subscription cycles) or
    -- Checkout Session id (one-time paid family orders). The generator
    -- receives it as the payload's order_id.
  profile_id            uuid not null references public.profiles (id) on delete cascade,
  tier                  text check (tier in ('member','plus')),
  source                text not null check (source in ('checkout','renewal')),
  stripe_ref            text,           -- session id / invoice id, as received
  overall_status        text not null default 'generating'
                        check (overall_status in ('generating','held_for_review',
                                                  'released','partial','failed',
                                                  'invocation_failed')),
  generator_overall_status text,        -- the generator run's claimed status, verbatim
  generated_at          timestamptz,    -- stamped by the result record
  last_error            text,           -- invocation failure detail (logged, retryable)
  ship_name             text,
  ship_address          jsonb,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

comment on table public.personalization_cycles is
  'One row per personalization cycle (order or subscription renewal). cycle_id is the contract idempotency key and the generator''s order_id. overall_status is derived from personalized_books by _personalization_cycle_rollup(); generator_overall_status is the run''s claim, kept as evidence only.';

create index if not exists personalization_cycles_profile_idx
  on public.personalization_cycles (profile_id, created_at desc);

-- ===========================================================================
-- 2. personalization_jobs — the invocation queue
--
-- One row per cycle (cycle_id UNIQUE — the idempotency key: a webhook
-- retry can never queue an order twice). payload is the generator's
-- input, byte-for-byte the shape generate.py consumes:
--   {"order_id": <cycle_id>,
--    "children": [{"child_id", "child_name", "birthdate", "lane",
--                  "birth_parsha", "book_id"}, …],
--    "ship_to": {…}            -- only when the order carried shipping
--   }
-- Lifecycle (status):
--   queued   recorded by the webhook; waiting for the runner.
--   running  claimed by the runner (claim_personalization_job()).
--   done     every child generated (or already existed, verified).
--   partial  some children generated, some failed (the generator's
--            own run status, mirrored).
--   failed   the run failed outright, or the runner itself failed
--            (last_error names it). The generator never re-runs on
--            its own: a failed job is revived only by an operator
--            resetting it to 'queued' (RUNBOOK.md) — attempts counts
--            every claim.
-- result_summary keeps the run's outcome in one place: the run status,
-- per-child statuses, the manifest rows ingested, and when.
-- ===========================================================================
create table if not exists public.personalization_jobs (
  id             uuid primary key default gen_random_uuid(),
  cycle_id       text not null unique
                 references public.personalization_cycles (cycle_id) on delete cascade,
  profile_id     uuid not null references public.profiles (id) on delete cascade,
  payload        jsonb not null,
  status         text not null default 'queued'
                 check (status in ('queued','running','done','partial','failed')),
  attempts       int not null default 0,
  last_error     text,
  result_summary jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  picked_up_at   timestamptz,
  finished_at    timestamptz
);

comment on table public.personalization_jobs is
  'The personalization invocation queue. stripe-webhook v4 records one row per cycle with the payload in generate.py''s exact input shape; the runner claims queued rows, runs the generator, uploads the PDFs, and ingests result.json + manifest.csv + verify.json. Operations only — no client access of any kind.';

create index if not exists personalization_jobs_queue_idx
  on public.personalization_jobs (status, created_at);

-- ===========================================================================
-- 3. personalized_books — one row per generated book
--
-- Lifecycle (status):
--   generating       the cycle is queued / the generator is working;
--                    no result yet.
--   held_for_review  the PDF is complete in Storage at storage_path
--                    and waits for the Detective. INVISIBLE to the
--                    family (RLS below).
--   released         the Detective flipped it; the family can see it
--                    and open it (signed URL via the read path, §7).
--   failed           generation failed; failure_reason names the
--                    class ('validation: …' / 'source package: …' /
--                    'render: …' from the generator, verbatim; the
--                    runner adds 'storage: …' for upload failures).
--                    The website's hold-with-notice state. No partial
--                    PDF ever sits at storage_path (the generator
--                    writes temp -> publish complete; the runner
--                    uploads only verified-complete PDFs).
--
-- storage_path is DETERMINISTIC under the contract —
--   personalization/{profile_id}/{child_id}/{cycle_id}/{book_slug}.pdf
-- in the private bucket 'personalization' — so the row carries it from
-- birth, before the file exists. (The generator's own work-area file
-- name, <order_id>__<book_id>__<child-slug>.pdf, is its business; the
-- runner maps file_ref -> this path at upload.) child_name /
-- book_title are "as generated": the webhook seeds the name from the
-- profile, the result ingest overwrites title + page count with the
-- generator's manifest values. sha256 is the manifest's hash of the
-- delivered PDF — the audit trail that the bytes reviewed are the
-- bytes delivered.
-- ===========================================================================
create table if not exists public.personalized_books (
  id            uuid primary key default gen_random_uuid(),
  cycle_id      text not null references public.personalization_cycles (cycle_id) on delete cascade,
  profile_id    uuid not null references public.profiles (id) on delete cascade,
  child_id      uuid not null references public.children (id) on delete cascade,
  child_name    text not null,          -- the child's name, as generated (verbatim)
  book_slug     text not null,          -- the generator's book_id (registry id)
  book_title    text,                   -- as generated (manifest wins)
  page_count    int check (page_count is null or page_count > 0),
  storage_path  text,                   -- deterministic contract path (see above)
  sha256        text,                   -- the manifest's hash of the delivered PDF
  status        text not null default 'generating'
                check (status in ('generating','held_for_review','released','failed')),
  failure_reason text,                  -- named class + detail, when status='failed'
  job_id        uuid references public.personalization_jobs (id) on delete set null,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (cycle_id, child_id, book_slug)
);

comment on table public.personalized_books is
  'One personalized book per (cycle, child, book). Born generating, lands held_for_review, visible to the family ONLY when released by the Detective gate (release_personalized_book / release_personalized_books_for_cycle, service_role only). Families read only their own released rows — RLS, not UI.';

create index if not exists personalized_books_profile_idx
  on public.personalized_books (profile_id, status, created_at desc);
create index if not exists personalized_books_cycle_idx
  on public.personalized_books (cycle_id, status);
create index if not exists personalized_books_child_idx
  on public.personalized_books (child_id, created_at desc);

-- updated_at maintenance (reuses the base schema's trigger function)
drop trigger if exists personalization_cycles_touch on public.personalization_cycles;
create trigger personalization_cycles_touch before update on public.personalization_cycles
  for each row execute function public.touch_updated_at();
drop trigger if exists personalization_jobs_touch on public.personalization_jobs;
create trigger personalization_jobs_touch before update on public.personalization_jobs
  for each row execute function public.touch_updated_at();
drop trigger if exists personalized_books_touch on public.personalized_books;
create trigger personalized_books_touch before update on public.personalized_books
  for each row execute function public.touch_updated_at();

-- ===========================================================================
-- 4. RLS + grants — anon nothing; a family reads ONLY its own RELEASED
--    books (and the cycles those books belong to); the owner reads
--    all; NO client writes anywhere; the jobs queue is service_role
--    only, with no client grants at all.
-- ===========================================================================
alter table public.personalization_cycles enable row level security;
alter table public.personalization_jobs   enable row level security;
alter table public.personalized_books     enable row level security;

revoke all on public.personalization_cycles, public.personalized_books
  from anon;
revoke all on public.personalization_jobs from anon, authenticated;
grant select on public.personalization_cycles, public.personalized_books
  to authenticated;

-- Books: own + released, or owner. Held/generating/failed rows do not
-- exist as far as a family client is concerned.
drop policy if exists personalized_books_select_released_own_or_owner
  on public.personalized_books;
create policy personalized_books_select_released_own_or_owner
  on public.personalized_books
  for select to authenticated
  using (public.current_user_verified()
         and ((profile_id = auth.uid() and status = 'released')
              or public.is_owner()));

-- Cycles: visible to the family only once something in them has been
-- released (overall 'released' or 'partial') — a held cycle is as
-- invisible as a held book. Owner reads all.
drop policy if exists personalization_cycles_select_visible_own_or_owner
  on public.personalization_cycles;
create policy personalization_cycles_select_visible_own_or_owner
  on public.personalization_cycles
  for select to authenticated
  using (public.current_user_verified()
         and ((profile_id = auth.uid()
               and overall_status in ('released','partial'))
              or public.is_owner()));

-- (personalization_jobs: RLS on, no policies, no grants — service_role
-- bypasses RLS and is the only reader/writer, via the functions below
-- and the runner.)

-- ===========================================================================
-- 5. Internal helper — the cycle rollup (single source of truth for
--    overall_status). Not client-callable.
-- ===========================================================================
create or replace function public._personalization_cycle_rollup(p_cycle_id text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  n_total int; n_gen int; n_held int; n_rel int; n_fail int;
  v_status text;
begin
  select count(*),
         count(*) filter (where status = 'generating'),
         count(*) filter (where status = 'held_for_review'),
         count(*) filter (where status = 'released'),
         count(*) filter (where status = 'failed')
    into n_total, n_gen, n_held, n_rel, n_fail
    from public.personalized_books where cycle_id = p_cycle_id;
  if n_total = 0 then
    return;  -- nothing to derive from (e.g. an invocation_failed row)
  end if;
  v_status := case
    when n_gen > 0  then 'generating'
    when n_rel = n_total then 'released'
    when n_rel > 0  then 'partial'
    when n_held > 0 then 'held_for_review'
    else 'failed'
  end;
  update public.personalization_cycles
     set overall_status = v_status
   where cycle_id = p_cycle_id
     and overall_status <> 'invocation_failed';
end;
$$;
revoke execute on function public._personalization_cycle_rollup(text)
  from public, anon, authenticated;
grant execute on function public._personalization_cycle_rollup(text)
  to service_role;

-- ===========================================================================
-- 6. service_role functions — webhook queueing, runner claim/finish,
--    result ingest, and the Detective gate (never client-callable;
--    same posture as activate_gift())
-- ===========================================================================

-- queue_personalization_job(...) — called by stripe-webhook v4 when a
-- paid family order lands or a subscription cycle renews. Creates the
-- cycle row, one 'generating' book row per generatable child, and the
-- queued job row carrying the generator payload — atomically.
-- Idempotent by the contract keys: if a job already exists for the
-- cycle, NOTHING is re-queued and the existing job id comes back
-- (webhook retries are no-ops). Calling it for an 'invocation_failed'
-- cycle REVIVES the cycle (the retry path).
-- p_books: [{child_id, child_name, book_slug, storage_path}]
-- Returns the job id.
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

-- record_invocation_failure(...) — when the webhook cannot even queue
-- a cycle (no generatable children, or the payload cannot be built),
-- the cycle exists with the reason instead of vanishing into a log
-- line. Never overwrites a cycle that already has a job.
create or replace function public.record_invocation_failure(
  p_cycle_id text, p_profile_id uuid, p_tier text, p_source text,
  p_stripe_ref text, p_error text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.personalization_cycles
    (cycle_id, profile_id, tier, source, stripe_ref,
     overall_status, last_error)
  values (p_cycle_id, p_profile_id, p_tier, p_source, p_stripe_ref,
          'invocation_failed', p_error)
  on conflict (cycle_id) do update
    set last_error = excluded.last_error
    where not exists (select 1 from public.personalization_jobs j
                       where j.cycle_id = p_cycle_id);
end;
$$;
revoke execute on function public.record_invocation_failure(
  text, uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.record_invocation_failure(
  text, uuid, text, text, text, text)
  to service_role;

-- claim_personalization_job() — the runner's claim: the oldest queued
-- job, atomically flipped to 'running' (SKIP LOCKED, so two runners
-- can never take the same job), attempts counted. Returns the job row
-- (payload included), or no row when the queue is empty.
-- FIX 2026-12-22 (test order): the UPDATE's bare "attempts" collided with the function's OUT parameter of the same name (ERROR 42702 on first claim). Qualified as personalization_jobs.attempts. Applied live the same night.
create or replace function public.claim_personalization_job()
returns table (job_id uuid, cycle_id text, profile_id uuid,
               payload jsonb, attempts int)
language plpgsql
security definer
set search_path = public
as $$
declare j public.personalization_jobs%rowtype;
begin
  select * into j from public.personalization_jobs
   where status = 'queued'
   order by created_at
   for update skip locked
   limit 1;
  if not found then
    return;
  end if;
  update public.personalization_jobs
     set status = 'running', attempts = personalization_jobs.attempts + 1,
         picked_up_at = now(), last_error = null
   where id = j.id
   returning * into j;
  job_id := j.id; cycle_id := j.cycle_id; profile_id := j.profile_id;
  payload := j.payload; attempts := j.attempts;
  return next;
end;
$$;
revoke execute on function public.claim_personalization_job()
  from public, anon, authenticated;
grant execute on function public.claim_personalization_job()
  to service_role;

-- finish_personalization_job(...) — the runner's report: terminal
-- status ('done' | 'partial' | 'failed'), the run summary (run status,
-- per-child outcomes, manifest rows ingested), and the error when the
-- RUNNER failed (a generator child failure is 'partial'/'failed' via
-- the run status, with per-book reasons on the book rows — not here).
create or replace function public.finish_personalization_job(
  p_job_id uuid, p_status text, p_result_summary jsonb, p_error text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_status not in ('done','partial','failed') then
    raise exception 'finish_personalization_job: bad status %', p_status;
  end if;
  update public.personalization_jobs
     set status = p_status, result_summary = p_result_summary,
         last_error = p_error, finished_at = now()
   where id = p_job_id;
end;
$$;
revoke execute on function public.finish_personalization_job(
  uuid, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.finish_personalization_job(
  uuid, text, jsonb, text)
  to service_role;

-- record_book_result(...) — one book of the generator's RESULT
-- RECORD, ingested by the runner from result.json + manifest.csv +
-- verify.json. p_status is the run's claim: 'failed' is honored (with
-- its named reason, verbatim); ANYTHING else lands as
-- 'held_for_review' — the generator can never release a book, by
-- design, even by accident. A released book is never moved backwards
-- by a late/duplicate ingest.
create or replace function public.record_book_result(
  p_cycle_id text, p_child_id uuid, p_book_slug text,
  p_child_name text, p_book_title text, p_page_count int,
  p_storage_path text, p_sha256 text, p_status text,
  p_failure_reason text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile uuid;
  v_status text := case when p_status = 'failed' then 'failed'
                        else 'held_for_review' end;
begin
  select profile_id into v_profile
    from public.personalization_cycles where cycle_id = p_cycle_id;
  if v_profile is null then
    raise exception 'record_book_result: unknown cycle %', p_cycle_id;
  end if;
  insert into public.personalized_books
    (cycle_id, profile_id, child_id, child_name, book_slug, book_title,
     page_count, storage_path, sha256, status, failure_reason)
  values (p_cycle_id, v_profile, p_child_id, p_child_name, p_book_slug,
          p_book_title, p_page_count, p_storage_path, p_sha256, v_status,
          case when v_status = 'failed' then p_failure_reason end)
  on conflict (cycle_id, child_id, book_slug) do update
    set child_name = excluded.child_name,
        book_title = excluded.book_title,
        page_count = excluded.page_count,
        storage_path = excluded.storage_path,
        sha256 = excluded.sha256,
        status = excluded.status,
        failure_reason = excluded.failure_reason
    where public.personalized_books.status <> 'released';
  perform public._personalization_cycle_rollup(p_cycle_id);
end;
$$;
revoke execute on function public.record_book_result(
  text, uuid, text, text, text, int, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.record_book_result(
  text, uuid, text, text, text, int, text, text, text, text)
  to service_role;

-- record_cycle_result(...) — the cycle-level half of the RESULT
-- RECORD: stamps generated_at and keeps the generator run's claimed
-- overall status verbatim. overall_status itself is re-derived from
-- the books (the rollup governs; see §1).
create or replace function public.record_cycle_result(
  p_cycle_id text, p_generated_at timestamptz, p_generator_overall_status text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.personalization_cycles
     set generated_at = coalesce(p_generated_at, generated_at, now()),
         generator_overall_status = coalesce(p_generator_overall_status,
                                             generator_overall_status)
   where cycle_id = p_cycle_id;
  perform public._personalization_cycle_rollup(p_cycle_id);
end;
$$;
revoke execute on function public.record_cycle_result(text, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.record_cycle_result(text, timestamptz, text)
  to service_role;

-- release_personalized_book(book) — THE DETECTIVE GATE, one book.
-- Only held_for_review -> released. Returns what happened so the
-- reviewer sees the flip (or why not).
create or replace function public.release_personalized_book(p_book_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare b public.personalized_books%rowtype;
begin
  select * into b from public.personalized_books
   where id = p_book_id for update;
  if not found then
    return jsonb_build_object('released', false, 'reason', 'book not found');
  end if;
  if b.status <> 'held_for_review' then
    return jsonb_build_object('released', false,
      'reason', 'book is ' || b.status || ', not held_for_review');
  end if;
  update public.personalized_books set status = 'released' where id = b.id;
  perform public._personalization_cycle_rollup(b.cycle_id);
  return jsonb_build_object('released', true, 'book_id', b.id,
    'cycle_id', b.cycle_id, 'child_name', b.child_name,
    'book_title', b.book_title);
end;
$$;
revoke execute on function public.release_personalized_book(uuid)
  from public, anon, authenticated;
grant execute on function public.release_personalized_book(uuid)
  to service_role;

-- release_personalized_books_for_cycle(cycle) — THE DETECTIVE GATE,
-- whole cycle: the natural review unit (one order, one family, one
-- pass). Flips every held book in the cycle; failed books stay failed
-- (they are the hold-with-notice, not a release candidate).
create or replace function public.release_personalized_books_for_cycle(
  p_cycle_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare n int;
begin
  update public.personalized_books set status = 'released'
   where cycle_id = p_cycle_id and status = 'held_for_review';
  get diagnostics n = row_count;
  perform public._personalization_cycle_rollup(p_cycle_id);
  return jsonb_build_object('released', n, 'cycle_id', p_cycle_id,
    'overall_status', (select overall_status
                         from public.personalization_cycles
                        where cycle_id = p_cycle_id));
end;
$$;
revoke execute on function public.release_personalized_books_for_cycle(text)
  from public, anon, authenticated;
grant execute on function public.release_personalized_books_for_cycle(text)
  to service_role;

-- ===========================================================================
-- 7. The client read path — personalized_book_path(book)
--
-- The family-facing list comes from a plain select on
-- personalized_books (RLS already restricts it to own + released).
-- For the FILE itself, the client asks this function for the storage
-- path: it answers ONLY when the row belongs to the caller AND is
-- released — a held book's path never leaves the database through a
-- client, even if the family guesses the book id. The client then
-- mints a short-lived signed URL for exactly that path (the Storage
-- policy in §8 independently enforces the same rule at the object
-- layer, so a guessed path cannot be signed either).
-- ===========================================================================
create or replace function public.personalized_book_path(p_book_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.current_user_verified() then
    return null;
  end if;
  return (select storage_path from public.personalized_books
           where id = p_book_id and profile_id = me
             and status = 'released');
end;
$$;
revoke execute on function public.personalized_book_path(uuid)
  from public, anon;
grant execute on function public.personalized_book_path(uuid)
  to authenticated;

-- ===========================================================================
-- 8. STORAGE — private bucket 'personalization'  ★ SEPARATE SECTION ★
-- Run ONLY after the bucket exists. The bucket itself is created
-- DASHBOARD-SIDE at deploy time (RUNBOOK.md step 2 — Supabase dashboard
-- -> Storage -> New bucket, name 'personalization', Public = OFF); it is
-- deliberately NOT created by this file, so this file can be reviewed
-- and re-run without touching Storage state. (The equivalent one-liner,
-- for the record: insert into storage.buckets (id, name, public)
-- values ('personalization', 'personalization', false)
-- on conflict (id) do nothing;)
--
-- Object rules:
--   * anon: nothing. No policy below names anon.
--   * authenticated SELECT (needed to mint a signed URL): ONLY for an
--     object that is the storage_path of the caller's own RELEASED
--     book — the same rule as personalized_book_path(), enforced at
--     the object layer.
--   * INSERT / UPDATE / DELETE: NO client policies at all. Writes are
--     service_role only (the runner uploads each verified PDF to its
--     deterministic contract path with its service credentials; the
--     webhook never touches Storage).
-- ===========================================================================
drop policy if exists personalization_objects_select_released_own
  on storage.objects;
create policy personalization_objects_select_released_own
  on storage.objects
  for select to authenticated
  using (bucket_id = 'personalization'
         and public.current_user_verified()
         and exists (select 1 from public.personalized_books b
                      where b.storage_path = 'personalization/' || storage.objects.name
                        and b.profile_id = auth.uid()
                        and b.status = 'released'));
-- FIX 2026-12-22 (found by the §6 test order, applied live the same night):
-- personalized_books.storage_path carries the bucket prefix
-- ('personalization/<profile>/<child>/<cycle>/<book>.pdf') while
-- storage.objects.name does not — the original comparison
-- (b.storage_path = storage.objects.name) could never match, so a RELEASED
-- book still returned 404 on signed-URL minting. The comparison now prefixes
-- the object name with the bucket. Verified live: held state 404 (correct),
-- released state signs and serves after this fix.
