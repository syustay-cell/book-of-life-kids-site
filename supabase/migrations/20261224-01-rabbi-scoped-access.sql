-- ============================================================================
-- 20261224-01 — F10: progress-scoped rabbi access
-- ============================================================================
-- Phase 1 of the Rabbi dashboard (Serg, 2026-12-24). Lands ON TOP of the
-- merged PR #8 code (main 9b78829).
--
-- Until now a rabbi with an accepted link could SELECT the WHOLE child row
-- from public.children (name, birth_date, born_after_sunset, hebrew date,
-- birth_parsha, progress jsonb, stars...). That is wider than the
-- educational relationship needs. F10 replaces it with a RESTRICTED
-- educational view:
--
--   * public.children is readable by the child's parent and the owner
--     ONLY. A rabbi reads NO child row directly.
--   * What a rabbi may see (name, lane, assigned reading Parsha, ceremony
--     date/countdown, relevant progress, submitted recordings, feedback
--     history) comes ONLY from the SECURITY DEFINER functions in
--     20261224-06-rabbi-dashboard.sql, which check the live gate below on
--     every call.
--   * The live gate: caller is email-verified, holds role='rabbi' NOW (a
--     profile that stops being a rabbi loses access at once), has an
--     ACCEPTED link to this child, and the child is not removed. A revoked,
--     declined or deleted link ends access immediately — no cached grant.
--   * Storage rules for the recordings and feedback buckets repeat the same
--     gate at the object layer (20261224-06).
--
-- Status: CANDIDATE — apply BEFORE the dashboard UI ships. The "My students"
-- stub and the scoping change ship in the SAME release (the stub read the
-- full child row; the dashboard reads the scoped view).
-- ============================================================================

-- 1. A rabbi no longer reads full child rows ---------------------------------
drop policy if exists children_select_parent_owner_or_linked_rabbi on public.children;
create policy children_select_parent_owner_or_linked_rabbi on public.children
  for select to authenticated
  using (
    public.current_user_verified()
    and (
      parent_id = auth.uid()
      or public.is_owner()
    )
  );

comment on policy children_select_parent_owner_or_linked_rabbi on public.children is
  'Only the child''s own parent and the owner read a child row. Rabbis read the scoped educational view through the rabbi_* SECURITY DEFINER functions (F10, 2026-12-24).';

-- 2. The live ancestor gate --------------------------------------------------
-- True only when the caller is verified, is a rabbi NOW, has an accepted
-- link to this child, and the child is not removed. Callable by
-- authenticated because the new tables'' RLS policies and the Storage
-- policies invoke it in the caller''s context.
create or replace function public._rabbi_link_ok(p_child uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    public.current_user_verified()
    and public.is_rabbi(auth.uid())
    and exists (
      select 1
      from public.rabbi_links rl
      join public.children c on c.id = rl.child_id
      where rl.child_id = p_child
        and rl.rabbi_profile_id = auth.uid()
        and rl.status = 'accepted'
        and c.removed_at is null
    ), false);
$$;

comment on function public._rabbi_link_ok(uuid) is
  'F10 gate: true only when the caller is a verified current rabbi with an accepted link to this non-removed child. Access ends the moment the link ends or the role leaves.';

revoke execute on function public._rabbi_link_ok(uuid) from public, anon;
grant execute on function public._rabbi_link_ok(uuid) to authenticated;
