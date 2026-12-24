-- ============================================================================
-- 20261224-04 — Family code linking (the Rabbi''s code)
-- ============================================================================
-- Phase 1, piece 5. Until now a parent could only link a rabbi through a
-- direct rabbi_links INSERT naming the rabbi''s profile id (out of band).
-- This adds the family-friendly path:
--
--   * The Rabbi has a CODE (public.rabbi_codes). The code names the Rabbi
--     — never a family, never an email, never a profile id. It is
--     replaceable (rabbi_issue_code) and revocable (rabbi_revoke_code).
--   * A parent enters the code -> rabbi_lookup_code returns the Rabbi''s
--     display name -> the parent picks a child -> family_request_link
--     creates a rabbi_links row in status 'invited'. The Rabbi then
--     accepts or declines (rabbi_respond_request); the parent can end the
--     link at any time (family_revoke_link / existing revoke path).
--   * Owner hand-link stays as RESCUE ONLY: the direct client INSERT
--     policy on rabbi_links is now owner-only. Parents can no longer name
--     an arbitrary rabbi_profile_id — they must go through the code.
--
-- Parent visibility: a parent sees links on THEIR children, also when the
-- owner made a rescue link (invited_by = owner). The select/update/delete
-- policies therefore key on children.parent_id = auth.uid(); this is safe
-- now that children''s select policy no longer references rabbi_links (F10,
-- 20261224-01).
--
-- Status: CANDIDATE — apply before the dashboard / link UI ships.
-- ============================================================================

-- 1. The code table -----------------------------------------------------------
create table if not exists public.rabbi_codes (
  rabbi_profile_id uuid primary key references public.profiles (id) on delete cascade,
  code text not null unique,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  rotated_at timestamptz,
  revoked_at timestamptz
);

comment on table public.rabbi_codes is
  'One family-linking code per rabbi. Names the Rabbi only (never a family, email or profile id). Replaceable with rabbi_issue_code, revocable with rabbi_revoke_code. Readable/writable only through the SECURITY DEFINER functions below.';

alter table public.rabbi_codes enable row level security;
revoke all on public.rabbi_codes from anon, authenticated;
-- No client policies: RPC-only surface (same posture as classroom_progress).

-- 2. Code generation helpers --------------------------------------------------
create or replace function public._new_rabbi_code()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  bytes bytea := gen_random_bytes(10);
  out text := '';
  i int;
begin
  for i in 0..9 loop
    out := out || substr(alphabet, (get_byte(bytes, i) % 32) + 1, 1);
    if i = 4 then out := out || '-'; end if;
  end loop;
  return out;
end;
$$;
revoke execute on function public._new_rabbi_code() from public, anon, authenticated;

create or replace function public._norm_rabbi_code(p text)
returns text
language sql
immutable
as $$
  select upper(regexp_replace(coalesce(p, ''), '[^A-Za-z0-9]', '', 'g'));
$$;
revoke execute on function public._norm_rabbi_code(text) from public, anon;
grant execute on function public._norm_rabbi_code(text) to authenticated;

-- 3. Rabbi: my code / replace / revoke ----------------------------------------
create or replace function public.rabbi_issue_code()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  c text;
  tries int := 0;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if not public.is_rabbi(me) then raise exception 'rabbis only'; end if;
  loop
    c := public._new_rabbi_code();
    begin
      insert into public.rabbi_codes (rabbi_profile_id, code, active, rotated_at, revoked_at)
      values (me, c, true, now(), null)
      on conflict (rabbi_profile_id) do update
        set code = excluded.code,
            active = true,
            rotated_at = now(),
            revoked_at = null;
      exit;
    exception when unique_violation then
      tries := tries + 1;
      if tries > 20 then
        raise exception 'could not issue a code — try again';
      end if;
    end;
  end loop;
  return jsonb_build_object('ok', true, 'active', true, 'code', c);
end;
$$;
revoke execute on function public.rabbi_issue_code() from public, anon;
grant execute on function public.rabbi_issue_code() to authenticated;

create or replace function public.rabbi_my_code()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  r public.rabbi_codes;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if not public.is_rabbi(me) then raise exception 'rabbis only'; end if;
  select * into r from public.rabbi_codes where rabbi_profile_id = me;
  if not found then
    return public.rabbi_issue_code();
  end if;
  if not r.active then
    return jsonb_build_object('ok', true, 'active', false, 'code', null,
                              'revoked_at', r.revoked_at);
  end if;
  return jsonb_build_object('ok', true, 'active', true, 'code', r.code,
                            'rotated_at', r.rotated_at);
end;
$$;
revoke execute on function public.rabbi_my_code() from public, anon;
grant execute on function public.rabbi_my_code() to authenticated;

create or replace function public.rabbi_revoke_code()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare me uuid := auth.uid();
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if not public.is_rabbi(me) then raise exception 'rabbis only'; end if;
  update public.rabbi_codes
     set active = false, revoked_at = now()
   where rabbi_profile_id = me;
  return jsonb_build_object('ok', true, 'active', false);
end;
$$;
revoke execute on function public.rabbi_revoke_code() from public, anon;
grant execute on function public.rabbi_revoke_code() to authenticated;

-- 4. Parent: look up the code -> the Rabbi''s name only -----------------------
create or replace function public.rabbi_lookup_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  me uuid := auth.uid();
  n text := public._norm_rabbi_code(p_code);
  r record;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if length(n) < 6 then
    return jsonb_build_object('ok', false, 'reason', 'bad_code');
  end if;
  select p.id as rabbi_id, p.display_name, p.role
    into r
    from public.rabbi_codes rc
    join public.profiles p on p.id = rc.rabbi_profile_id
   where rc.active
     and replace(rc.code, '-', '') = n;
  if not found or r.role <> 'rabbi' then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  return jsonb_build_object('ok', true,
    'rabbi_name', coalesce(nullif(btrim(r.display_name), ''), 'Your Rabbi'));
end;
$$;
revoke execute on function public.rabbi_lookup_code(text) from public, anon;
grant execute on function public.rabbi_lookup_code(text) to authenticated;

-- 5. Parent: request a link for one child using the code ----------------------
create or replace function public.family_request_link(p_code text, p_child uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  n text := public._norm_rabbi_code(p_code);
  c public.children;
  r record;
  rl public.rabbi_links;
  rname text;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  select * into c from public.children where id = p_child and parent_id = me;
  if not found then raise exception 'child not found for this account'; end if;
  if c.removed_at is not null then raise exception 'child is removed'; end if;
  if length(n) < 6 then
    return jsonb_build_object('ok', false, 'reason', 'bad_code');
  end if;
  select p.id as rabbi_id, p.display_name, p.role
    into r
    from public.rabbi_codes rc
    join public.profiles p on p.id = rc.rabbi_profile_id
   where rc.active
     and replace(rc.code, '-', '') = n;
  if not found or r.role <> 'rabbi' then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  rname := coalesce(nullif(btrim(r.display_name), ''), 'Your Rabbi');
  select * into rl from public.rabbi_links
   where child_id = p_child and rabbi_profile_id = r.rabbi_id;
  if found then
    if rl.status in ('invited', 'accepted') then
      return jsonb_build_object('ok', true, 'status', rl.status,
        'rabbi_name', rname, 'link_id', rl.id);
    end if;
    -- A declined or revoked earlier attempt is cleared for a fresh ask.
    delete from public.rabbi_links where id = rl.id;
  end if;
  insert into public.rabbi_links (child_id, rabbi_profile_id, invited_by, status)
  values (p_child, r.rabbi_id, me, 'invited')
  returning * into rl;
  return jsonb_build_object('ok', true, 'status', 'invited',
    'rabbi_name', rname, 'link_id', rl.id);
end;
$$;
revoke execute on function public.family_request_link(text, uuid) from public, anon;
grant execute on function public.family_request_link(text, uuid) to authenticated;

-- 6. Parent: my links (with the Rabbi''s name) ---------------------------------
create or replace function public.family_my_links()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  me uuid := auth.uid();
  out jsonb;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'link_id', rl.id,
      'child_id', rl.child_id,
      'child_name', c.name,
      'rabbi_name', coalesce(nullif(btrim(p.display_name), ''), 'Your Rabbi'),
      'status', rl.status,
      'created_at', rl.created_at,
      'responded_at', rl.responded_at
    ) order by rl.created_at desc), '[]'::jsonb)
    into out
    from public.rabbi_links rl
    join public.children c on c.id = rl.child_id
    join public.profiles p on p.id = rl.rabbi_profile_id
   where c.parent_id = me
     and c.removed_at is null;
  return out;
end;
$$;
revoke execute on function public.family_my_links() from public, anon;
grant execute on function public.family_my_links() to authenticated;

-- 7. Parent: end a link at any time -------------------------------------------
create or replace function public.family_revoke_link(p_link uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  rl public.rabbi_links;
  c public.children;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  select * into rl from public.rabbi_links where id = p_link for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select * into c from public.children where id = rl.child_id;
  if not found or c.parent_id <> me then
    raise exception 'not your link';
  end if;
  if rl.status <> 'revoked' then
    update public.rabbi_links set status = 'revoked' where id = p_link;
  end if;
  return jsonb_build_object('ok', true, 'status', 'revoked');
end;
$$;
revoke execute on function public.family_revoke_link(uuid) from public, anon;
grant execute on function public.family_revoke_link(uuid) to authenticated;

-- 8. Rabbi: pending requests, accept / decline --------------------------------
create or replace function public.rabbi_pending_requests()
returns jsonb
language plpgsql
security definer
set search_path = public
stable
as $$
declare
  me uuid := auth.uid();
  out jsonb;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if not public.is_rabbi(me) then raise exception 'rabbis only'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'link_id', rl.id,
      'child_id', rl.child_id,
      'child_name', c.name,
      'lane', c.lane,
      'requested_at', rl.created_at
    ) order by rl.created_at), '[]'::jsonb)
    into out
    from public.rabbi_links rl
    join public.children c on c.id = rl.child_id
   where rl.rabbi_profile_id = me
     and rl.status = 'invited'
     and c.removed_at is null;
  return out;
end;
$$;
revoke execute on function public.rabbi_pending_requests() from public, anon;
grant execute on function public.rabbi_pending_requests() to authenticated;

create or replace function public.rabbi_respond_request(p_link uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  rl public.rabbi_links;
  c public.children;
  new_status text := case when p_accept then 'accepted' else 'declined' end;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if not public.is_rabbi(me) then raise exception 'rabbis only'; end if;
  select * into rl from public.rabbi_links where id = p_link for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if rl.rabbi_profile_id <> me then raise exception 'not your request'; end if;
  if rl.status <> 'invited' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending', 'status', rl.status);
  end if;
  select * into c from public.children where id = rl.child_id;
  if not found or c.removed_at is not null then
    return jsonb_build_object('ok', false, 'reason', 'child_unavailable');
  end if;
  update public.rabbi_links
     set status = new_status, responded_at = now()
   where id = p_link;
  return jsonb_build_object('ok', true, 'status', new_status, 'link_id', p_link);
end;
$$;
revoke execute on function public.rabbi_respond_request(uuid, boolean) from public, anon;
grant execute on function public.rabbi_respond_request(uuid, boolean) to authenticated;

-- 9. rabbi_links policies: parent = parent of the child; insert = owner rescue -
drop policy if exists rabbi_links_select_parties_or_owner on public.rabbi_links;
create policy rabbi_links_select_parties_or_owner on public.rabbi_links
  for select to authenticated
  using (
    public.current_user_verified()
    and (
      rabbi_profile_id = auth.uid()
      or exists (
        select 1 from public.children c
        where c.id = rabbi_links.child_id and c.parent_id = auth.uid()
      )
      or public.is_owner()
    )
  );

drop policy if exists rabbi_links_insert_parent_or_owner on public.rabbi_links;
create policy rabbi_links_insert_owner_rescue on public.rabbi_links
  for insert to authenticated
  with check (
    public.current_user_verified()
    and public.is_owner()
    and status = 'invited'
    and public.is_rabbi(rabbi_profile_id)
    and exists (select 1 from public.children c where c.id = rabbi_links.child_id)
  );

drop policy if exists rabbi_links_update_parties_or_owner on public.rabbi_links;
create policy rabbi_links_update_parties_or_owner on public.rabbi_links
  for update to authenticated
  using (
    public.current_user_verified()
    and (
      rabbi_profile_id = auth.uid()
      or exists (
        select 1 from public.children c
        where c.id = rabbi_links.child_id and c.parent_id = auth.uid()
      )
      or public.is_owner()
    )
  )
  with check (
    public.current_user_verified()
    and (
      rabbi_profile_id = auth.uid()
      or exists (
        select 1 from public.children c
        where c.id = rabbi_links.child_id and c.parent_id = auth.uid()
      )
      or public.is_owner()
    )
  );

drop policy if exists rabbi_links_delete_parties_or_owner on public.rabbi_links;
create policy rabbi_links_delete_parties_or_owner on public.rabbi_links
  for delete to authenticated
  using (
    public.current_user_verified()
    and (
      rabbi_profile_id = auth.uid()
      or exists (
        select 1 from public.children c
        where c.id = rabbi_links.child_id and c.parent_id = auth.uid()
      )
      or public.is_owner()
    )
  );
