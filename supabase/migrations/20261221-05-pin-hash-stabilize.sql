-- pin-hash-stabilize (2026-12-21): the PIN hash was bound to the
-- key's token (md5(token_hash:pin:link_id)), so "Show a new key"
-- (kid_reissue rotates token_hash on the same row) silently killed
-- the child's PIN — drive-proven: panel said "PIN: set", the new key
-- rejected it. The PIN belongs to the CHILD, not to one key token:
-- canonical formula is now md5(child_id:pin), which survives every
-- reissue. kid_enter accepts the legacy formula once and rewrites
-- the stored hash to the canonical one (self-healing; no child's
-- existing PIN breaks unless her key is reissued before her next
-- entry — then the parent's Reset PIN is the path, as designed).

create or replace function public.kid_enter(p_token text, p_pin text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  l public.child_links;
  c public.children;
  g text;
begin
  select * into l from public.child_links
   where token_hash = md5(coalesce(p_token, '')) limit 1;
  if not found then return jsonb_build_object('status', 'notfound'); end if;
  if l.revoked then return jsonb_build_object('status', 'revoked'); end if;
  if l.locked_until is not null and l.locked_until > now() then
    return jsonb_build_object('status', 'locked');
  end if;
  if p_pin is null or p_pin !~ '^\d{4}$' then
    return jsonb_build_object('status', 'badpin');
  end if;

  if l.pin_hash is null then
    -- First open = claim: she sets her own PIN (canonical formula).
    update public.child_links
       set pin_hash = md5(l.child_id::text || ':' || p_pin),
           attempts = 0, last_used_at = now()
     where id = l.id;
    l.pin_hash := 'set';
  elsif l.pin_hash = md5(l.child_id::text || ':' || p_pin) then
    null; -- canonical match
  elsif l.pin_hash = md5(l.token_hash || ':' || p_pin || ':' || l.id::text) then
    -- Legacy match (hash bound to the old token): heal it forward.
    update public.child_links
       set pin_hash = md5(l.child_id::text || ':' || p_pin)
     where id = l.id;
  else
    if l.attempts + 1 >= 5 then
      update public.child_links
         set attempts = 0, locked_until = now() + interval '15 minutes'
       where id = l.id;
      return jsonb_build_object('status', 'locked');
    end if;
    update public.child_links set attempts = attempts + 1 where id = l.id;
    return jsonb_build_object('status', 'wrong', 'tries_left', 5 - (l.attempts + 1));
  end if;

  -- Success: issue a 12-hour grant.
  g := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  update public.child_links
     set grant_hash = md5(g), grant_expires = now() + interval '12 hours',
         attempts = 0, last_used_at = now()
   where id = l.id
   returning * into l;
  select * into c from public.children where id = l.child_id;
  return jsonb_build_object('status', 'ok')
         || public._kid_grant_payload(l, c, g);
end;
$$;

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
     set pin_hash = md5(l.child_id::text || ':' || p_pin),
         attempts = 0, locked_until = null
   where id = l.id;
  return jsonb_build_object('ok', true);
end;
$$;

grant execute on function public.kid_enter(text, text) to anon, authenticated;
grant execute on function public.kid_set_pin(uuid, text) to authenticated;
