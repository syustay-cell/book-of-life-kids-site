-- Book of Life Kids — the parent is a first-class profile (Serg, 2026-12-21).
-- Every account gets ONE special child row flagged is_parent: it carries
-- the parent's own learning identity. Its ledger key is the literal
-- 'parent' everywhere (local store, classroom_progress, game_scores,
-- Golden Key RPCs), so the parent's progress is a branch of the same
-- account — never mixed with any child's.
alter table public.children add column if not exists is_parent boolean not null default false;

create or replace function public._kid_child_key(c public.children)
returns text
language sql immutable
as $$ select case when c.is_parent then 'parent'
                  else lower(btrim(c.name)) || '|' || coalesce(c.birth_date::text, '') end; $$;

create or replace function public.ensure_parent_profile()
returns uuid
language plpgsql security definer set search_path = public
as $$
declare v_id uuid; v_name text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select id into v_id from public.children
   where parent_id = auth.uid() and is_parent limit 1;
  if v_id is not null then return v_id; end if;
  select coalesce(nullif(btrim(display_name), ''), split_part(email, '@', 1))
    into v_name from public.profiles where id = auth.uid();
  insert into public.children (parent_id, name, birth_date, lane, is_parent)
  values (auth.uid(), coalesce(v_name, 'Parent'), null, '5-12', true)
  returning id into v_id;
  return v_id;
end; $$;
grant execute on function public.ensure_parent_profile() to authenticated;

-- Backfill: every existing account gets its parent profile now.
insert into public.children (parent_id, name, birth_date, lane, is_parent)
select p.id,
       coalesce(nullif(btrim(p.display_name), ''), split_part(p.email, '@', 1)),
       null, '5-12', true
  from public.profiles p
 where not exists (select 1 from public.children c
                    where c.parent_id = p.id and c.is_parent);
