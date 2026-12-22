-- Owner entitlement fix (Detective case, 2026-12-21): grant_monthly_tokens
-- was the one RPC with NO owner bypass — the owner (role='owner', no
-- membership row) got 'not_a_member'. record_listen already carries the
-- owner clause; this gives grant_monthly_tokens the identical rule:
-- owner = member for entitlement, always. Body otherwise unchanged
-- (verified against the live definition pulled 2026-12-21 18:55 EST).
create or replace function public.grant_monthly_tokens()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  per date := date_trunc('month', current_date)::date;
  amt int;
  bal int;
begin
  if uid is null then raise exception 'sign-in required'; end if;
  if not public.current_user_verified() then raise exception 'email verification required'; end if;
  if not exists (select 1 from public.memberships m
                 where m.profile_id = uid and m.status = 'active'
                   and (m.current_period_end is null or m.current_period_end > now()))
     and not exists (select 1 from public.profiles p
                     where p.id = uid and p.role = 'owner')
  then
    return jsonb_build_object('granted', false, 'reason', 'not_a_member');
  end if;
  select coalesce((select (value)::int from public.settings
                   where key = 'member_tokens_monthly'), 100) into amt;
  insert into public.token_balances (profile_id, period_start, balance, granted)
  values (uid, per, amt, amt)
  on conflict (profile_id, period_start) do nothing;
  select balance into bal from public.token_balances
  where profile_id = uid and period_start = per;
  return jsonb_build_object('granted', true, 'balance', bal);
end;
$$;
