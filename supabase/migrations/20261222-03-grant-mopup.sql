-- ============================================================================
-- F6 GRANT MOP-UP (2026-12-22), corrected.
--
-- Supabase gives anon and authenticated their OWN execute grant on every new
-- function, separate from PostgreSQL's PUBLIC grant. Revoking from PUBLIC
-- alone leaves both roles able to call it, so revoke from anon by name, then
-- grant authenticated by name. (record_game_score and set_child_teacher had
-- no explicit authenticated grant in any earlier migration.)
--
-- Standing rule: every new SECURITY DEFINER function ends with an explicit
-- REVOKE FROM PUBLIC, ANON, AUTHENTICATED plus only the grants it needs.
-- ============================================================================

revoke execute on function public.record_game_score(text, int, int, text) from public, anon;
grant  execute on function public.record_game_score(text, int, int, text) to authenticated;

revoke execute on function public.set_child_teacher(uuid, text) from public, anon;
grant  execute on function public.set_child_teacher(uuid, text) to authenticated;

revoke execute on function public.kid_set_pin(uuid, text) from public, anon;
grant  execute on function public.kid_set_pin(uuid, text) to authenticated;

revoke execute on function public.ensure_parent_profile() from public, anon;
grant  execute on function public.ensure_parent_profile() to authenticated;

-- Internal helper: only classroom_push() calls it, and that runs as its owner.
revoke execute on function public._my_child_keys() from public, anon, authenticated;
