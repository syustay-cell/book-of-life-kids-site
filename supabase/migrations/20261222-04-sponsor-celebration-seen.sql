-- ===========================================================================
-- 20261222-04 — Sponsor celebration seen marker (Your Books card)
-- ===========================================================================
-- Serg, 2026-12-22 5:41 PM: when the daily sponsor release gives a family
-- a book, the family gets a CELEBRATION in their account — not a system
-- notice. The "Your Books" panel shows a congratulations card for a
-- released sponsored book waiting unacknowledged; opening the book or
-- closing the card marks it seen.
--
-- Smallest honest seen-marker: ONE nullable timestamp on the assignment
-- row. NULL = not acknowledged yet. It is written only through
-- sponsor_mark_celebration_seen() (SECURITY DEFINER): sponsor_assignments
-- has NO client write policy by design — the anonymity wall stays
-- structural. The function touches only the caller's OWN book assignment
-- and never reads or returns any sponsor side. The sponsor is never
-- named anywhere.
--
-- Status: CANDIDATE — not applied live; Claude's check and Serg's merge
-- like the other 2026-12-22 candidates. The panel's celebration query is
-- optional, so "Your Books" works unchanged until this migration applies.
-- ===========================================================================

alter table public.sponsor_assignments
  add column if not exists celebration_seen_at timestamptz;

comment on column public.sponsor_assignments.celebration_seen_at is
  'When the family acknowledged their sponsored-book congratulations card (opened the book or closed the card). NULL = waiting unacknowledged. Written only by sponsor_mark_celebration_seen() for the row''s own profile.';

create or replace function public.sponsor_mark_celebration_seen(p_assignment_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return false;
  end if;
  update public.sponsor_assignments
     set celebration_seen_at = now()
   where id = p_assignment_id
     and profile_id = v_uid
     and kind = 'book'
     and celebration_seen_at is null;
  return found;
end;
$$;

comment on function public.sponsor_mark_celebration_seen(uuid) is
  'Marks the signed-in family''s own sponsored-book celebration seen. Returns true when this call set the timestamp; false when it was already seen, not theirs, or not a book assignment. No sponsor-side data is read.';

revoke execute on function public.sponsor_mark_celebration_seen(uuid) from public, anon;
grant execute on function public.sponsor_mark_celebration_seen(uuid) to authenticated;
