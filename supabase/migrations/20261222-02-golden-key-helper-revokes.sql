-- 20261222-02 — Golden Key internal helpers: record the execute-grant lock
-- ============================================================================
-- This file RECORDS a fix that was applied directly to the live database on
-- 2026-12-22 (PIN-exposure finding, closed the same day): four internal
-- SECURITY DEFINER helpers from 20261221-02-golden-key.sql still carried the
-- default PUBLIC execute grant, so anyone could call them. The live fix
-- revoked EXECUTE from public/anon/authenticated; service_role retains it
-- (the public kid_* entry points call these helpers internally).
-- It is written as a migration so a database rebuilt from this repo keeps
-- the lock. REVOKE is idempotent — safe to run where already applied.
-- _kid_child_key is deliberately NOT touched here: it is a computed-column
-- helper whose grant is a separate policy question (Detective item, open).

revoke execute on function public._kid_link_by_token(text) from public, anon, authenticated;
revoke execute on function public._kid_full_access(uuid) from public, anon, authenticated;
revoke execute on function public._kid_grant_payload(public.child_links, public.children, text) from public, anon, authenticated;
revoke execute on function public._kid_check(text, text) from public, anon, authenticated;
