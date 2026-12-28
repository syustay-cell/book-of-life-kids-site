-- Tikkun HaKlali — the 40-day walk (Serg's order, 2026-12-28).
-- A man presses "Begin the 40 days" himself; nobody is enrolled for
-- him. Each day he reads, he marks it — the mark is his own
-- attestation, and the counter shows only days actually marked.
-- The journey completes at 40 marks. Days are counted truthfully:
-- the calendar day number and the marks count are both stored/shown
-- as they are; nothing is back-filled and no miss is hidden.
create table if not exists public.tikkun_journeys (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  started_on date not null default (now() at time zone 'America/New_York')::date,
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.tikkun_days (
  journey_id uuid not null references public.tikkun_journeys(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  day_date date not null,
  created_at timestamptz not null default now(),
  primary key (journey_id, day_date)
);
alter table public.tikkun_journeys enable row level security;
alter table public.tikkun_days enable row level security;
create policy tikkun_journeys_own on public.tikkun_journeys
  for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy tikkun_days_own on public.tikkun_days
  for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
