-- Piece 1b (2026-12-21): the Golden Key grant payload carries the
-- child's teacher, so kid mode opens with HER teacher (Rebecca or
-- Menachem), not always Menachem. One place changes — every caller
-- of _kid_grant_payload (kid_enter, kid_resume) inherits it.
create or replace function public._kid_grant_payload(l public.child_links, c public.children, p_grant text)
returns jsonb
language sql security definer set search_path = public
as $$
  select jsonb_build_object(
    'grant', p_grant,
    'first_name', split_part(c.name, ' ', 1),
    'child_key', public._kid_child_key(c),
    'lane', c.lane,
    'rooms', l.rooms,
    'teacher', coalesce(c.teacher, 'menachem'),
    'full_access', public._kid_full_access(l.parent_id)
  );
$$;
