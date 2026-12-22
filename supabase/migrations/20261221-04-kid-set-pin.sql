-- kid_set_pin (2026-12-21, Serg's one-PIN-per-child plan): the parent
-- sets a child's Golden Key PIN from the panel — the same record
-- kid_enter claims at first open, the same hash formula
-- (md5(token_hash || ':' || pin || ':' || link id)), so a PIN set in
-- the panel opens the key, and a PIN claimed at the key is the one
-- the panel shows as "set". Setting also clears any wrong-try lock:
-- the parent's reset path never locks the family out.
create or replace function public.kid_set_pin(p_link_id uuid, p_pin text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  l public.child_links;
begin
  if uid is null then raise exception 'sign-in required'; end if;
  if p_pin is null or p_pin !~ '^\d{4}$' then raise exception 'PIN must be exactly 4 numbers'; end if;
  select * into l from public.child_links
   where id = p_link_id and parent_id = uid;
  if not found then raise exception 'link not found for this account'; end if;
  if l.revoked then raise exception 'this key is turned off'; end if;
  update public.child_links
     set pin_hash = md5(l.token_hash || ':' || p_pin || ':' || l.id::text),
         attempts = 0, locked_until = null
   where id = l.id;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.kid_set_pin(uuid, text) to authenticated;
