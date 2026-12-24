-- ============================================================================
-- 20261224-06 — The Rabbi dashboard read path + private storage rules
-- ============================================================================
-- Phase 1, piece 6 (and the storage half of F10 / recordings).
--
-- rabbi_dashboard() is the ONE read the dashboard uses. It returns ONLY the
-- restricted educational view for the caller's OWN accepted links:
--   name · lane · assigned reading Parsha · ceremony date + countdown ·
--   confirmed/suggested track · readiness mark · seven aliyot (step, child
--   mark, rabbi mark) · submitted recordings (newest first, heard/unheard) ·
--   feedback history · pending link requests.
-- Every call re-checks the live gate (_rabbi_link_ok): the caller must be a
-- verified current rabbi with an accepted link to a non-removed child. A
-- removed child, an ended link, or a profile that stops being a rabbi
-- disappears from this function at once. An unlinked rabbi gets nothing.
--
-- Listening is NOT a mark: recording_views only records "heard".
--
-- Storage (two private buckets, created DASHBOARD-SIDE with Public = OFF):
--   * 'child-recordings' — object path {parent_id}/{child_id}/{aliyah}/{id}.ext
--       read   : parent of the child, linked rabbi (live gate), owner
--       insert : parent of the child + permission record + feature ON
--       delete : parent of the child (delete-any-time)
--   * 'rabbi-feedback'   — object path {rabbi_id}/{child_id}/{id}.ext
--       read   : the authoring rabbi, the child''s parent, owner
--       insert : linked rabbi (live gate)
--   Writes never overwrite; the object name must match the same shape the
--   RPCs accept (20261224-05).
--
-- Status: CANDIDATE — apply before the release.
-- ============================================================================

-- 1. The dashboard read -------------------------------------------------------
create or replace function public.rabbi_dashboard()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  r record;
  arr jsonb := '[]'::jsonb;
  obj jsonb;
  requests jsonb;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if not public.is_rabbi(me) then
    raise exception 'rabbis only';
  end if;

  for r in
    select rl.id as link_id, c.id as child_id, c.name, c.lane,
           t.reading_parsha, t.ceremony_date, t.confirmed_by, t.confirmed_at,
           t.suggested_reading_parsha, t.suggested_ceremony_date,
           t.readiness, t.readiness_at,
           (t.ceremony_date - current_date) as days_until,
           (select count(*) from public.child_recordings rec
             where rec.child_id = c.id
               and rec.deleted_at is null and rec.delete_by > current_date
               and not exists (select 1 from public.recording_views v
                                where v.recording_id = rec.id
                                  and v.rabbi_profile_id = me)) as unheard,
           (select max(rec.submitted_at) from public.child_recordings rec
             where rec.child_id = c.id
               and rec.deleted_at is null and rec.delete_by > current_date
               and not exists (select 1 from public.recording_views v
                                where v.recording_id = rec.id
                                  and v.rabbi_profile_id = me)) as newest_unheard_at
      from public.rabbi_links rl
      join public.children c on c.id = rl.child_id and c.removed_at is null
      left join public.bar_mitzvah_tracks t on t.child_id = c.id
     where rl.rabbi_profile_id = me
       and rl.status = 'accepted'
     order by newest_unheard_at desc nulls last, c.name
  loop
    obj := jsonb_build_object(
      'link_id', r.link_id,
      'child_id', r.child_id,
      'name', r.name,
      'lane', r.lane,
      'reading_parsha', r.reading_parsha,
      'ceremony_date', r.ceremony_date,
      'confirmed_by', r.confirmed_by,
      'confirmed_at', r.confirmed_at,
      'suggested_reading_parsha', r.suggested_reading_parsha,
      'suggested_ceremony_date', r.suggested_ceremony_date,
      'days_until', r.days_until,
      'readiness', r.readiness,
      'readiness_at', r.readiness_at,
      'unheard', r.unheard,
      'newest_unheard_at', r.newest_unheard_at,
      'aliyot', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'aliyah', g.n,
            'step', coalesce(ap.step, 0),
            'child_mark', ap.child_mark,
            'child_marked_at', ap.child_marked_at,
            'rabbi_mark', ap.rabbi_mark,
            'rabbi_marked_at', ap.rabbi_marked_at
          ) order by g.n), '[]'::jsonb)
          from generate_series(1, 7) as g(n)
          left join public.aliyah_progress ap
                 on ap.child_id = r.child_id and ap.aliyah = g.n
      ),
      'recordings', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', rec.id,
            'aliyah', rec.aliyah,
            'step', rec.step,
            'duration_seconds', rec.duration_seconds,
            'mime_type', rec.mime_type,
            'storage_path', rec.storage_path,
            'submitted_at', rec.submitted_at,
            'delete_by', rec.delete_by,
            'listened', exists (select 1 from public.recording_views v
                                 where v.recording_id = rec.id
                                   and v.rabbi_profile_id = me)
          ) order by rec.submitted_at desc), '[]'::jsonb)
          from (
            select * from public.child_recordings rec0
             where rec0.child_id = r.child_id
               and rec0.deleted_at is null
               and rec0.delete_by > current_date
             order by rec0.submitted_at desc
             limit 30
          ) rec
      ),
      'feedback', (
        select coalesce(jsonb_agg(jsonb_build_object(
            'id', f.id,
            'aliyah', f.aliyah,
            'kind', f.kind,
            'body', f.body,
            'storage_path', f.storage_path,
            'duration_seconds', f.duration_seconds,
            'created_at', f.created_at,
            'by_me', f.rabbi_profile_id = me
          ) order by f.created_at desc), '[]'::jsonb)
          from (
            select * from public.rabbi_feedback f0
             where f0.child_id = r.child_id
             order by f0.created_at desc
             limit 30
          ) f
      )
    );
    arr := arr || jsonb_build_array(obj);
  end loop;

  requests := public.rabbi_pending_requests();
  return jsonb_build_object('ok', true, 'students', arr, 'requests', requests);
end;
$$;
revoke execute on function public.rabbi_dashboard() from public, anon;
grant execute on function public.rabbi_dashboard() to authenticated;

-- 2. Storage gate helpers -----------------------------------------------------
create or replace function public._recording_can_read(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    public.current_user_verified()
    and exists (
      select 1 from public.child_recordings r
       where r.storage_path = p_name
         and r.deleted_at is null
         and r.delete_by > current_date
         and (
           public.is_owner()
           or exists (select 1 from public.children c
                       where c.id = r.child_id and c.parent_id = auth.uid())
           or public._rabbi_link_ok(r.child_id)
         )
    ), false);
$$;
revoke execute on function public._recording_can_read(text) from public, anon;
grant execute on function public._recording_can_read(text) to authenticated;

create or replace function public._recording_can_upload(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    public.current_user_verified()
    and public.recordings_enabled()
    and split_part(p_name, '/', 1) = auth.uid()::text
    and split_part(p_name, '/', 2) ~ '^[0-9a-fA-F-]{36}$'
    and exists (
      select 1 from public.children c
       where c.id::text = split_part(p_name, '/', 2)
         and c.parent_id = auth.uid()
         and c.removed_at is null
         and exists (select 1 from public.recording_permissions rp
                      where rp.child_id = c.id and rp.revoked_at is null)
    ), false);
$$;
revoke execute on function public._recording_can_upload(text) from public, anon;
grant execute on function public._recording_can_upload(text) to authenticated;

create or replace function public._recording_can_delete(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    public.current_user_verified()
    and split_part(p_name, '/', 1) = auth.uid()::text
    and split_part(p_name, '/', 2) ~ '^[0-9a-fA-F-]{36}$'
    and exists (
      select 1 from public.children c
       where c.id::text = split_part(p_name, '/', 2)
         and c.parent_id = auth.uid()
    ), false);
$$;
revoke execute on function public._recording_can_delete(text) from public, anon;
grant execute on function public._recording_can_delete(text) to authenticated;

create or replace function public._feedback_can_upload(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    public.current_user_verified()
    and public.is_rabbi(auth.uid())
    and split_part(p_name, '/', 1) = auth.uid()::text
    and split_part(p_name, '/', 2) ~ '^[0-9a-fA-F-]{36}$'
    and public._rabbi_link_ok(split_part(p_name, '/', 2)::uuid), false);
$$;
revoke execute on function public._feedback_can_upload(text) from public, anon;
grant execute on function public._feedback_can_upload(text) to authenticated;

create or replace function public._feedback_can_read(p_name text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    public.current_user_verified()
    and exists (
      select 1 from public.rabbi_feedback f
      join public.children c on c.id = f.child_id
       where f.storage_path = p_name
         and (
           public.is_owner()
           or f.rabbi_profile_id = auth.uid()
           or (c.parent_id = auth.uid() and c.removed_at is null)
           or public._rabbi_link_ok(f.child_id)
         )
    ), false);
$$;
revoke execute on function public._feedback_can_read(text) from public, anon;
grant execute on function public._feedback_can_read(text) to authenticated;

-- 3. Storage policies — private buckets 'child-recordings', 'rabbi-feedback' --
-- Run ONLY after the buckets exist (Supabase dashboard -> Storage -> New
-- bucket, Public = OFF; the bucket rows themselves are not created here).
drop policy if exists child_recordings_objects_select on storage.objects;
create policy child_recordings_objects_select on storage.objects
  for select to authenticated
  using (bucket_id = 'child-recordings' and public._recording_can_read(storage.objects.name));

drop policy if exists child_recordings_objects_insert on storage.objects;
create policy child_recordings_objects_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'child-recordings' and public._recording_can_upload(storage.objects.name));

drop policy if exists child_recordings_objects_delete on storage.objects;
create policy child_recordings_objects_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'child-recordings' and public._recording_can_delete(storage.objects.name));

drop policy if exists rabbi_feedback_objects_select on storage.objects;
create policy rabbi_feedback_objects_select on storage.objects
  for select to authenticated
  using (bucket_id = 'rabbi-feedback' and public._feedback_can_read(storage.objects.name));

drop policy if exists rabbi_feedback_objects_insert on storage.objects;
create policy rabbi_feedback_objects_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'rabbi-feedback' and public._feedback_can_upload(storage.objects.name));
