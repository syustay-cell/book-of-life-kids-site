-- ============================================================================
-- Book of Life Kids — Supabase schema (DRAFT — built 2026-12-19, NOT applied)
-- Project: book-of-life-kids  (https://brtflcjxriwpdgrmiflm.supabase.co)
--
-- Design rules baked in (owner-approved spec, 2026-12-19):
--   * ONE login for everyone. Roles (owner/member/sponsor/rabbi) are
--     recognized AFTER sign-in from profiles.role. The owner is invisible:
--     nothing in the schema or site marks an "owner door".
--   * Email is required at signup and must be VERIFIED before the homepage
--     opens. Verification itself lives in Supabase Auth (auth.users.
--     email_confirmed_at); this schema never re-implements it — and
--     rls-policies.sql ENFORCES it in the database (every policy and RPC
--     checks current_user_verified()), so no session of any kind reaches
--     data before the email is confirmed.
--   * Children exist ONLY inside a family's private account (profiles ->
--     children). No public page ever touches the children table.
--   * Card-on-file is an INVITE, never a gate: card_state is
--     connected | skipped | exempt. Only the owner may be 'exempt'
--     (enforced by trigger in rls-policies.sql).
--   * Free accounts get a weekly listen allowance (default 3, owner-
--     adjustable in settings); members listen unlimited.
--   * Membership includes a monthly AI token allowance (default 100,
--     owner-adjustable in settings).
--   * Sponsors see AGGREGATES ONLY — never a family row (see
--     sponsor_overview() in rls-policies.sql).
--   * Rabbis see ONLY children whose families linked them AND whom they
--     accepted (rabbi_links.status = 'accepted').
--   * No prices anywhere in this schema. Money fields are Stripe IDs only.
--
-- Apply order: 1) schema.sql  2) rls-policies.sql
-- Both files are idempotent-ish for a fresh project: run on an EMPTY public
-- schema. Re-running on a populated project is NOT supported.
-- ============================================================================

create extension if not exists "pgcrypto";  -- gen_random_uuid()

-- ---------------------------------------------------------------------------
-- profiles — one row per auth user, created by trigger (see rls-policies.sql)
-- ---------------------------------------------------------------------------
create table public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  email         text not null,               -- mirror of auth.users.email (auth is source of truth)
  display_name  text,                        -- the grown-up's name, as they type it
  role          text not null default 'member'
                check (role in ('owner','member','sponsor','rabbi')),
  card_state    text not null default 'skipped'
                check (card_state in ('connected','skipped','exempt')),
  card_step_completed_at timestamptz,        -- null = the card invite has not been shown/answered yet
  limited_notice_dismissed boolean not null default false,
  -- Welcome survey (answered INSIDE the account, after verification):
  survey        jsonb not null default '{}'::jsonb
                check (pg_column_size(survey) < 8192),
    -- shape: { "for_whom": "my_kids"|"myself"|"both",
    --          "my_birth_date": "YYYY-MM-DD", "my_birth_after_sunset": bool,
    --          "kids_age_ranges": ["0-5","5-12","12+"], "city": "..." }
  survey_completed_at timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on table public.profiles is
  'One row per auth user. role is set ONLY by the owner (seed) or an owner action — never by the user themselves (trigger-enforced).';
comment on column public.profiles.card_state is
  'connected | skipped | exempt. exempt is owner-only (trigger-enforced). skipped includes "not asked yet" — the card step is an invite, never a gate.';

-- Exactly ONE owner can ever exist. This makes self-escalation to a second
-- owner impossible at the database level, not just in policy.
create unique index profiles_single_owner
  on public.profiles ((true)) where role = 'owner';

create index profiles_role_idx on public.profiles (role);

-- ---------------------------------------------------------------------------
-- children — a family's children. Private. Only ever written by the parent
-- inside their account settings (child-privacy rule, 2026-12-19).
-- ---------------------------------------------------------------------------
create table public.children (
  id            uuid primary key default gen_random_uuid(),
  parent_id     uuid not null references public.profiles (id) on delete cascade,
  name          text not null,
  lane          text not null check (lane in ('0-5','5-12','12+')),
  birth_date    date,                        -- Gregorian, as the parent entered it
  born_after_sunset boolean not null default false,
  -- Hebrew birthday (computed at save time by the site, stored for display):
  hebrew_day    int,
  hebrew_month  text,                        -- e.g. 'Tishrei', 'Adar I'
  hebrew_year   int,
  hebrew_date_text text,                     -- e.g. '12 Tishrei 5780'
  birth_parsha  text,                        -- Parsha of the child's birth week
  stars         int not null default 0 check (stars >= 0),
  progress      jsonb not null default '{}'::jsonb
                check (pg_column_size(progress) < 16384),
    -- free-form per-child progress: listens done, games, level state, etc.
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

create index children_parent_idx on public.children (parent_id);

-- ---------------------------------------------------------------------------
-- memberships — at most one row per profile. Written ONLY by the owner (or,
-- later, by a Stripe webhook running as service_role). Clients can read
-- their own row but can NEVER create/activate their own membership.
-- ---------------------------------------------------------------------------
create table public.memberships (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null unique references public.profiles (id) on delete cascade,
  status        text not null default 'none'
                check (status in ('none','active','past_due','canceled')),
  funded_by     text not null default 'self'
                check (funded_by in ('self','sponsor_pool')),
  stripe_customer_id     text,
  stripe_subscription_id text,
  current_period_end     timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

comment on column public.memberships.funded_by is
  'sponsor_pool = this membership is covered by the pooled sponsor lane. The family is never told who; sponsors never learn whom (aggregates only).';

-- ---------------------------------------------------------------------------
-- listens — weekly listen counter per profile. Clients may READ their own
-- row. Writes happen ONLY through record_listen() (rls-policies.sql), which
-- enforces the free allowance server-side. No direct client INSERT/UPDATE.
-- ---------------------------------------------------------------------------
create table public.listens (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null references public.profiles (id) on delete cascade,
  week_start    date not null,               -- Monday of the week (date_trunc('week'))
  count         int not null default 0 check (count >= 0),
  unique (profile_id, week_start)
);

create index listens_profile_week_idx on public.listens (profile_id, week_start);

-- ---------------------------------------------------------------------------
-- token_balances — monthly AI token balance per profile. Clients may READ
-- their own row. Writes happen ONLY through grant/consume functions in
-- rls-policies.sql (monthly grant on membership, spend_tokens() to consume).
-- ---------------------------------------------------------------------------
create table public.token_balances (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null references public.profiles (id) on delete cascade,
  period_start  date not null,               -- first day of the month
  balance       int not null default 0 check (balance >= 0),
  granted       int not null default 0 check (granted >= 0),
  unique (profile_id, period_start)
);

create index token_balances_profile_period_idx
  on public.token_balances (profile_id, period_start);

-- ---------------------------------------------------------------------------
-- rabbi_links — a family links a rabbi to ONE child; the rabbi must accept
-- before he sees anything. Statuses: invited -> accepted | declined;
-- either side may move an accepted link to revoked.
-- ---------------------------------------------------------------------------
create table public.rabbi_links (
  id            uuid primary key default gen_random_uuid(),
  child_id      uuid not null references public.children (id) on delete cascade,
  rabbi_profile_id uuid not null references public.profiles (id) on delete cascade,
  invited_by    uuid not null references public.profiles (id) on delete cascade,
    -- always the child's parent (enforced by INSERT policy)
  status        text not null default 'invited'
                check (status in ('invited','accepted','declined','revoked')),
  created_at    timestamptz not null default now(),
  responded_at  timestamptz,
  unique (child_id, rabbi_profile_id)
);

create index rabbi_links_rabbi_status_idx on public.rabbi_links (rabbi_profile_id, status);
create index rabbi_links_child_idx on public.rabbi_links (child_id);

-- ---------------------------------------------------------------------------
-- settings — owner-adjustable defaults. Readable by any signed-in user
-- (these are product defaults, not secrets — NEVER put a secret here).
-- Writable by the owner only.
-- ---------------------------------------------------------------------------
create table public.settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.profiles (id)
);

insert into public.settings (key, value, description) values
  ('free_listens_per_week', '3'::jsonb,
   'Full listens per week for a free (non-member) account. Members listen unlimited. Owner-adjustable.'),
  ('member_tokens_monthly', '100'::jsonb,
   'AI tokens granted each month with an active membership. Owner-adjustable.'),
  ('sponsor_cohort_minimum', '10'::jsonb,
   'Sponsor aggregate counts are suppressed below this many sponsored families, so no count can identify a family. Owner-adjustable.');

-- ---------------------------------------------------------------------------
-- updated_at maintenance
-- ---------------------------------------------------------------------------
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger profiles_touch  before update on public.profiles
  for each row execute function public.touch_updated_at();
create trigger children_touch  before update on public.children
  for each row execute function public.touch_updated_at();
create trigger memberships_touch before update on public.memberships
  for each row execute function public.touch_updated_at();
