-- Teacher system, Piece 1 of the Route B port (2026-12-21).
-- Per-child teacher pick: 'menachem' (default) or 'rebecca'.
-- The pick is the parent's, saved per child (Consolidated Classroom
-- Plan, approved by Serg 2026-12-21). Voice purity: the classroom
-- resolves every helper clip from the ACTIVE child's teacher library.

alter table public.children
  add column if not exists teacher text not null default 'menachem';

-- Parent-authenticated setter, mirroring kid_set_pin's pattern:
-- the caller must own the child row (children.parent_id = auth.uid()).
create or replace function public.set_child_teacher(p_child_id uuid, p_teacher text)
returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  uid uuid := auth.uid();
  c public.children;
begin
  if uid is null then raise exception 'sign-in required'; end if;
  if p_teacher is null or p_teacher not in ('menachem','rebecca') then
    raise exception 'teacher must be menachem or rebecca';
  end if;
  select * into c from public.children
   where id = p_child_id and parent_id = uid;
  if not found then raise exception 'child not found for this account'; end if;
  update public.children set teacher = p_teacher where id = c.id;
  return jsonb_build_object('ok', true, 'teacher', p_teacher);
end;
$$;
