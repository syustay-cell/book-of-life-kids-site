-- Book of Life Kids — CLASSROOM PROGRESS SYNC (2026-12-21).
-- Serg's rule: child progress is recorded ONCE and the parent view must
-- always reflect it. Until now the Classroom ledger lived only in a
-- device-local store, so progress recorded in one browser (e.g. the
-- Golden Key opened from Messages) never reached the parent's panel in
-- another. This table is the shared ledger of record; devices keep
-- their local store as a working cache and sync through these RPCs.
-- Items: 'L:<letterOrder>:<activity>' (letters) and word facts
-- 'WROW:<wordId>:<beat>:<date>:<c>' / 'WTEST:<week>:<date>:<decode>:<p>'.

create table if not exists public.classroom_progress (
  profile_id uuid not null references public.profiles(id) on delete cascade,
  child_key  text not null,
  item       text not null,
  done_on    date not null default current_date,
  updated_at timestamptz not null default now(),
  primary key (profile_id, child_key, item)
);
alter table public.classroom_progress enable row level security;
-- RPC-only surface (same pattern as the games system): no direct policies.

-- The caller's own child keys (a parent may only sync their own children).
create or replace function public._my_child_keys()
returns setof text language sql security definer set search_path = public stable
as $$ select public._kid_child_key(c) from public.children c where c.parent_id = auth.uid(); $$;

-- Parent: pull the whole family's classroom progress.
create or replace function public.classroom_pull_all()
returns table(child_key text, item text, done_on date)
language sql security definer set search_path = public stable
as $$ select cp.child_key, cp.item, cp.done_on from public.classroom_progress cp
      where cp.profile_id = auth.uid(); $$;

-- Parent: push items for one of their children. p_items = [{item, done_on}].
create or replace function public.classroom_push(p_child_key text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare uid uuid := auth.uid(); n int := 0; it jsonb;
begin
  if uid is null then raise exception 'sign-in required'; end if;
  if p_child_key not in (select public._my_child_keys()) then
    raise exception 'not your child';
  end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    insert into public.classroom_progress(profile_id, child_key, item, done_on)
    values (uid, p_child_key, it->>'item', coalesce((it->>'done_on')::date, current_date))
    on conflict (profile_id, child_key, item)
      do update set done_on = least(public.classroom_progress.done_on, excluded.done_on),
                    updated_at = now();
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'accepted', n);
end $$;

-- Kid session: pull her own progress (Golden Key grant).
create or replace function public.kid_classroom_pull(p_token text, p_grant text)
returns table(item text, done_on date)
language plpgsql security definer set search_path = public stable
as $$
declare l public.child_links; c public.children;
begin
  l := public._kid_check(p_token, p_grant);
  if l.id is null then raise exception 'kid grant not valid'; end if;
  select * into c from public.children where id = l.child_id;
  return query select cp.item, cp.done_on from public.classroom_progress cp
   where cp.profile_id = l.parent_id
     and cp.child_key = public._kid_child_key(c);
end $$;

-- Kid session: push items for herself.
create or replace function public.kid_classroom_push(p_token text, p_grant text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = public
as $$
declare l public.child_links; c public.children; ck text; it jsonb; n int := 0;
begin
  l := public._kid_check(p_token, p_grant);
  if l.id is null then raise exception 'kid grant not valid'; end if;
  select * into c from public.children where id = l.child_id;
  ck := public._kid_child_key(c);
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    insert into public.classroom_progress(profile_id, child_key, item, done_on)
    values (l.parent_id, ck, it->>'item', coalesce((it->>'done_on')::date, current_date))
    on conflict (profile_id, child_key, item)
      do update set done_on = least(public.classroom_progress.done_on, excluded.done_on),
                    updated_at = now();
    n := n + 1;
  end loop;
  update public.child_links set last_used_at = now() where id = l.id;
  return jsonb_build_object('ok', true, 'accepted', n);
end $$;

-- Backfill: the 2026-12-19 migration seed (the family's real baseline)
-- becomes server truth under the owner's profile, dated at the migration.
create temp table _seed_items(child_key text, item text) on commit drop;
insert into _seed_items(child_key, item) values
  ('aurora yustayeva|2020-04-10', 'L:1:meet'),
  ('aurora yustayeva|2020-04-10', 'L:1:hear'),
  ('aurora yustayeva|2020-04-10', 'L:1:trace'),
  ('aurora yustayeva|2020-04-10', 'L:1:color'),
  ('aurora yustayeva|2020-04-10', 'L:1:game'),
  ('joshua yustayeva|2022-01-28', 'L:1:game'),
  ('joshua yustayeva|2022-01-28', 'L:1:meet'),
  ('thalia yustayeva|2026-01-03', 'L:1:trace'),
  ('thalia yustayeva|2026-01-03', 'L:2:meet');
insert into public.classroom_progress(profile_id, child_key, item, done_on)
select p.id, s.child_key, s.item, date '2026-12-19'
  from _seed_items s
  join public.profiles p on p.email = 'syustay@gmail.com'
on conflict (profile_id, child_key, item) do nothing;

select child_key, count(*) as items from public.classroom_progress group by 1 order by 1;

grant execute on function public.classroom_pull_all() to authenticated;
grant execute on function public.classroom_push(text, jsonb) to authenticated;
grant execute on function public.kid_classroom_pull(text, text) to anon, authenticated;
grant execute on function public.kid_classroom_push(text, text, jsonb) to anon, authenticated;
