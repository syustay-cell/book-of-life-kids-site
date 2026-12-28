-- kid_can_print (Serg's print law, 2026-12-28): printing is a
-- paying-member privilege. The Golden Key kid room holds no account
-- session, so the server answers for the family: validate the kid
-- grant exactly as kid_check does, then check the PARENT account —
-- owner role, or a live paid membership (active within its period,
-- or canceled with period remaining). Returns only a boolean.
-- Applied live 2026-12-28 via the SQL editor; verified by read-back
-- (bogus grant -> false; proacl shows execute for anon+authenticated).
create or replace function public.kid_can_print(p_token text, p_grant text)
returns boolean
language plpgsql security definer set search_path = public
as $$
declare
  l public.child_links;
  r text;
  m record;
begin
  l := public._kid_check(p_token, p_grant);
  if l.id is null then return false; end if;
  select role into r from public.profiles where id = l.parent_id;
  if r = 'owner' then return true; end if;
  select status, current_period_end into m from public.memberships where profile_id = l.parent_id limit 1;
  if m is null then return false; end if;
  if m.status = 'active' and (m.current_period_end is null or m.current_period_end > now()) then return true; end if;
  if m.status = 'canceled' and m.current_period_end > now() then return true; end if;
  return false;
end;
$$;
revoke all on function public.kid_can_print(text, text) from public;
grant execute on function public.kid_can_print(text, text) to anon, authenticated;
