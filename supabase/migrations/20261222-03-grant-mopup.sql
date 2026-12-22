-- ============================================================================
-- F6 GRANT MOP-UP (2026-12-22) — Sweep 1 stragglers
--
-- Standing rule: every new SECURITY DEFINER function ends with explicit
-- REVOKE EXECUTE FROM PUBLIC (and any wider roles that must not call it)
-- plus narrow GRANTs. Default PUBLIC execute is never left in place.
--
-- These five functions still carried the PostgreSQL default PUBLIC grant.
-- Signatures match the live definitions in earlier migrations. Existing
-- narrow grants (authenticated / service_role) are preserved exactly;
-- only PUBLIC is stripped where no broader revoke was already recorded.
-- ============================================================================

revoke execute on function public.record_game_score(text, int, int, text) from public;

revoke execute on function public.set_child_teacher(uuid, text) from public;

revoke execute on function public.kid_set_pin(uuid, text) from public;
grant execute on function public.kid_set_pin(uuid, text) to authenticated;

revoke execute on function public.ensure_parent_profile() from public;
grant execute on function public.ensure_parent_profile() to authenticated;

revoke execute on function public._my_child_keys() from public, anon, authenticated;