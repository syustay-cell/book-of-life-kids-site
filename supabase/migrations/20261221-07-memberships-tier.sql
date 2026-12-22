-- memberships.tier (2026-12-21, Serg's emblem system): the panel's
-- corner emblem needs to know WHICH paid tier a member holds —
-- 'member' (the $10 digital house) or 'plus' (member + the boxes).
-- The Stripe webhook sets it from the subscription's prices (the
-- $36 box price present = plus). NULL for free / sponsored rows.
alter table public.memberships
  add column if not exists tier text
  check (tier in ('member', 'plus'));
