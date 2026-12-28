-- The Daily Practices marking system (Serg, 2026-12-28): ONE system for
-- every daily practice in the Blessings Room — a man begins a practice
-- himself, and each day he does it, the day fills in. Tefillin is the
-- first practice on it; the Tikkun keeps its own tables (shipped
-- 20261228-03) and is read into the same display.
create table public.practice_starts (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  practice text not null,
  started_on date not null default (timezone('America/New_York', now()))::date,
  created_at timestamptz not null default now(),
  primary key (profile_id, practice)
);
create table public.practice_marks (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  practice text not null,
  day_date date not null,
  created_at timestamptz not null default now(),
  primary key (profile_id, practice, day_date)
);
alter table public.practice_starts enable row level security;
alter table public.practice_marks enable row level security;
create policy practice_starts_own on public.practice_starts
  for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy practice_marks_own on public.practice_marks
  for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
