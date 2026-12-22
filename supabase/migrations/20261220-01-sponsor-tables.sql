-- ============================================================================
-- Book of Life Kids — Sponsor lane: tables (APPLIED 2026-12-21 (tables, RLS, functions live; meter verified anon-callable, tables 401 to anon))
-- Migration 01 of the sponsor backend. Run AFTER the base schema.sql and
-- rls-policies.sql (it references public.profiles, public.children,
-- public.settings and the touch_updated_at() trigger function).
-- Companion files: 02-sponsor-rls.sql, 03-sponsor-functions.sql,
--                  04-daily-release-job.md
--
-- Design rules carried over from the tzedakah layer plan (2026-12-19),
-- the build report (2026-12-20) and the base schema:
--   * A sponsorship is a PURCHASE that funds books. Nothing in this schema
--     uses donation wording — no "donor", no "donation", anywhere.
--   * Sponsors and families are anonymous to each other, in both
--     directions. No table here links a sponsor to a family: sponsor_units
--     knows who PAID, sponsor_assignments knows who RECEIVED, and no row,
--     view, or function ever joins the two.
--   * The public meter counts BOOKS and TRACKS, never dollars, never
--     families. Money fields are Stripe IDs only (base-schema rule).
--   * The list moves strictly in sign-up order ("everything goes by
--     order"): sponsor_list.joined_at is the place in line and is frozen
--     by a guard trigger in 02-sponsor-rls.sql.
--   * One free book per family per day, for now — enforced by the release
--     function in 03 (settings key sponsor_release_per_family_per_day),
--     never by page JavaScript.
--   * A sponsored family is never cut mid-term: nothing in this backend
--     ends, pauses, or shortens anything a family already received. The
--     release job only ADDS assignments.
--
-- Idempotency: this file uses IF NOT EXISTS / ON CONFLICT DO NOTHING
-- throughout and is safe to re-run (unlike the base files, which target a
-- fresh project). 02 uses DROP POLICY IF EXISTS before each CREATE POLICY.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- sponsor_units — the pool. One row per funded unit created by a sponsor
-- purchase: a 'book' unit (from the $36/mo per-child books sponsorship,
-- which funds Monthly Box units that release book by book) or a
-- 'bar_mitzvah_track' unit (from the $99 one-time track sponsorship).
-- A unit is 'available' until the release job assigns it, then 'assigned'
-- forever — units are never un-assigned and never expire.
-- Written ONLY by the owner or service_role (Stripe webhook). No client
-- writes (see 02). sponsor_profile_id is the BUYER's account; it is never
-- exposed to any recipient and never joined to assignments.
-- ---------------------------------------------------------------------------
create table if not exists public.sponsor_units (
  id              uuid primary key default gen_random_uuid(),
  kind            text not null check (kind in ('book','bar_mitzvah_track')),
  status          text not null default 'available'
                  check (status in ('available','assigned')),
  sponsor_profile_id uuid references public.profiles (id) on delete set null,
    -- null is legitimate: a sponsorship can be recorded by the owner for a
    -- buyer whose account is not the point (e.g. back-filled order email).
  stripe_payment_intent_id text,     -- money fields are Stripe IDs only
  created_at      timestamptz not null default now(),
  assigned_at     timestamptz        -- set once, by the release function
);

create index if not exists sponsor_units_pool_idx
  on public.sponsor_units (kind, status, created_at);
  -- the release job drains the pool oldest-first within each kind.

-- ---------------------------------------------------------------------------
-- sponsor_list — the advance list. One row per family, joined inside their
-- free account. joined_at IS the place in line. Children are NOT stored
-- here — they live in public.children under the same parent_id and are
-- read from there at release time (child-privacy rule).
-- status: 'waiting' (in line) | 'paused' (family asked to hold) |
--         'left' (family left the list; row kept so order history and
--         past assignments stay explainable).
-- ---------------------------------------------------------------------------
create table if not exists public.sponsor_list (
  id              uuid primary key default gen_random_uuid(),
  profile_id      uuid not null unique references public.profiles (id) on delete cascade,
  joined_at       timestamptz not null default now(),
  status          text not null default 'waiting'
                  check (status in ('waiting','paused','left')),
  last_release_on date,              -- last day a book/track reached this family
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

comment on table public.sponsor_list is
  'The sponsored-books advance list. joined_at is the place in line and never changes (guard trigger in 02). One row per family; non-members (free accounts) are the list by design.';

create index if not exists sponsor_list_queue_idx
  on public.sponsor_list (status, joined_at);
  -- the release job scans the waiting line in joined_at order.

-- ---------------------------------------------------------------------------
-- sponsor_assignments — one row per release: a book or a Bar Mitzvah track
-- that reached a family. This table is the meter's source of truth:
--   books sponsored  = count of 'book' units ever created
--   books delivered  = count of 'book' assignments
--   tracks sponsored = count of 'bar_mitzvah_track' units ever created
-- (see sponsor_meter() in 03 — counts only, no rows ever leave the DB).
--
-- book_key identifies the actual book (e.g. 'vayechi-5-12') so the
-- no-duplicate rule can be checked: a family never receives the same
-- book twice. For tracks, book_key is null and child_id is required by
-- the release function (a track belongs to one child).
-- delivery: 'digital' (in the family's account the same morning) and/or
-- 'printed' (the physical book follows). Plan rule: on an empty printed
-- pool the first gift is DIGITAL — nobody waits empty-handed — so a
-- digital assignment may exist with printed_sent_at still null.
-- Written ONLY by the release function / owner / service_role (see 02).
-- ---------------------------------------------------------------------------
create table if not exists public.sponsor_assignments (
  id              uuid primary key default gen_random_uuid(),
  unit_id         uuid not null unique references public.sponsor_units (id) on delete restrict,
    -- a unit funds exactly one assignment; a delivered book is never
    -- silently un-counted by deleting its unit.
  profile_id      uuid not null references public.profiles (id) on delete cascade,
  child_id        uuid references public.children (id) on delete set null,
  kind            text not null check (kind in ('book','bar_mitzvah_track')),
  book_key        text,              -- null for tracks
  released_on     date not null default current_date,
  digital_sent_at timestamptz,       -- digital book opened in their account
  printed_sent_at timestamptz,       -- printed book handed to fulfillment
  emailed_at      timestamptz,       -- release email confirmed sent (runner stamps this)
  created_at      timestamptz not null default now()
);

comment on table public.sponsor_assignments is
  'One release to one family. Never joined to sponsor_units.sponsor_profile_id in any view or function: the anonymity wall is structural, not a display rule.';

-- The no-duplicate rule, enforced by the database itself: the same book
-- can never be assigned twice to the same family.
create unique index if not exists sponsor_assignments_no_dup_book
  on public.sponsor_assignments (profile_id, book_key)
  where kind = 'book' and book_key is not null;

create index if not exists sponsor_assignments_family_idx
  on public.sponsor_assignments (profile_id, released_on);
create index if not exists sponsor_assignments_kind_idx
  on public.sponsor_assignments (kind, released_on);

-- ---------------------------------------------------------------------------
-- settings — sponsor release knobs (owner-adjustable, like the base seeds)
-- ---------------------------------------------------------------------------
insert into public.settings (key, value, description) values
  ('sponsor_release_per_family_per_day', '1'::jsonb,
   'Books released to one family per daily release run. Serg: one per family per day, for now; grows as sponsorship grows. Owner-adjustable.'),
  ('sponsor_release_enabled', 'true'::jsonb,
   'Master switch for the daily sponsor release job. When false the job runs, counts, and releases nothing. Owner-adjustable.')
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- updated_at maintenance (reuses the base schema's trigger function)
-- ---------------------------------------------------------------------------
drop trigger if exists sponsor_list_touch on public.sponsor_list;
create trigger sponsor_list_touch before update on public.sponsor_list
  for each row execute function public.touch_updated_at();
