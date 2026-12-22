-- Golden Key follow-up: kid_status probe (2026-12-21).
-- Lets kid.html show "choose your PIN" vs "enter your PIN" without
-- touching the attempt counter. Side-effect free.
create or replace function public.kid_status(p_token text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare l public.child_links;
begin
  select * into l from public.child_links
   where token_hash = md5(coalesce(p_token, '')) limit 1;
  if not found then return jsonb_build_object('status', 'notfound'); end if;
  if l.revoked then return jsonb_build_object('status', 'revoked'); end if;
  if l.locked_until is not null and l.locked_until > now() then
    return jsonb_build_object('status', 'locked');
  end if;
  if l.pin_hash is null then return jsonb_build_object('status', 'unclaimed'); end if;
  return jsonb_build_object('status', 'ready');
end;
$$;

grant execute on function public.kid_status(text) to anon, authenticated;
