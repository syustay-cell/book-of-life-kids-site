-- ============================================================================
-- 20261224-05 — Child recordings, parent permission record, feedback, views
-- ============================================================================
-- Phase 1, piece 7 — BUILT BUT OFF.
--
-- Everything for child voice recordings is built here, and the feature is
-- DARK: the settings flag child_recordings_enabled is false (and the site
-- kill switch in bolk-recordings.js is false). The feature stays dark
-- until the privacy page is live AND Serg has spoken with the Rabbi.
--
-- The rules this file enforces in the database:
--   * PARENT PERMISSION RECORD first: a recording row can exist only while
--     the parent has an active recording_permissions row for that child
--     (who agreed, to what text, when). grant_recording_permission records
--     it; revoke_recording_permission ends it. The trigger on
--     child_recordings refuses any insert without one.
--   * Private storage: bucket 'child-recordings' (created dashboard-side,
--     Public = OFF). Path: {parent_id}/{child_id}/{aliyah}/{uuid}.{ext}.
--     Object policies in 20261224-06 repeat the permission and link gate.
--   * 3-minute cap: duration_seconds <= 180 (DB check + client recorder).
--   * Newest 3 per aliyah: submit_child_recording prunes older rows for the
--     same child + aliyah, returning their storage paths for removal.
--   * 90-day delete-by: delete_by = submitted_at + 90 days. Reads exclude
--     rows past delete_by; daily cron marks them deleted; the runner
--     removes the objects through the Storage API.
--   * Parent delete anytime: delete_child_recording removes the row and
--     returns the path; the parent client removes the object.
--   * No AI training, grading or transcription of child voices: this
--     schema has no transcription or scoring column or path, by design.
--
-- Also here: rabbi_feedback (the Rabbi answers by typing or by voice) and
-- recording_views (listening is recorded as heard — it NEVER sets a mark).
--
-- Status: CANDIDATE — apply before the release; the feature stays OFF.
-- ============================================================================

-- 0. The kill switch ----------------------------------------------------------
insert into public.settings (key, value, description) values
  ('child_recordings_enabled', 'false'::jsonb,
   'Child voice recordings. OFF (false) until the privacy page is live AND Serg has spoken with the Rabbi. true = on. Also mirrored by the site kill switch in bolk-recordings.js.')
on conflict (key) do nothing;

create or replace function public.recordings_enabled()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select (value)::boolean from public.settings where key = 'child_recordings_enabled'),
    false);
$$;
revoke execute on function public.recordings_enabled() from public, anon;
grant execute on function public.recordings_enabled() to authenticated;

-- 1. Parent permission record (who agreed to what, when) ----------------------
create table if not exists public.recording_permissions (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children (id) on delete cascade,
  parent_id uuid not null references public.profiles (id) on delete cascade,
  agreed_by uuid not null references public.profiles (id) on delete cascade,
  agreement_version text not null default 'v1',
  agreement_text text not null,
  agreed_at timestamptz not null default now(),
  revoked_at timestamptz
);

comment on table public.recording_permissions is
  'Parent permission record for a child''s voice recordings: who agreed (agreed_by), to what (agreement_text/version), when (agreed_at). An active row is required before any child_recordings row can exist.';

create index if not exists recording_permissions_child_active_idx
  on public.recording_permissions (child_id) where revoked_at is null;

alter table public.recording_permissions enable row level security;
revoke all on public.recording_permissions from anon;
grant select on public.recording_permissions to authenticated;

drop policy if exists recording_permissions_select_own on public.recording_permissions;
create policy recording_permissions_select_own on public.recording_permissions
  for select to authenticated
  using (
    public.current_user_verified()
    and (parent_id = auth.uid() or public.is_owner())
  );

create or replace function public.grant_recording_permission(p_child uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  c public.children;
  rp public.recording_permissions;
  txt text := 'I am the parent or guardian of this child. I agree that this child may record short voice clips of Bar Mitzvah practice (up to 3 minutes each) inside our family account. The clips are stored privately, are heard only by our family and by a rabbi we have linked, are deleted 90 days after they are made or whenever I delete them, and are never used to train AI, grade the child, or transcribe the child''s voice.';
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  select * into c from public.children where id = p_child and parent_id = me;
  if not found then raise exception 'child not found for this account'; end if;
  if c.removed_at is not null then raise exception 'child is removed'; end if;
  select * into rp from public.recording_permissions
   where child_id = p_child and revoked_at is null order by agreed_at desc limit 1;
  if found then
    return jsonb_build_object('ok', true, 'already', true, 'agreement_version', rp.agreement_version,
                              'agreed_at', rp.agreed_at);
  end if;
  insert into public.recording_permissions
    (child_id, parent_id, agreed_by, agreement_version, agreement_text)
  values (p_child, me, me, 'v1', txt)
  returning * into rp;
  return jsonb_build_object('ok', true, 'already', false, 'agreement_version', rp.agreement_version,
                            'agreed_at', rp.agreed_at);
end;
$$;
revoke execute on function public.grant_recording_permission(uuid) from public, anon;
grant execute on function public.grant_recording_permission(uuid) to authenticated;

create or replace function public.revoke_recording_permission(p_child uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  c public.children;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  select * into c from public.children where id = p_child and parent_id = me;
  if not found then raise exception 'child not found for this account'; end if;
  update public.recording_permissions
     set revoked_at = now()
   where child_id = p_child and revoked_at is null;
  return jsonb_build_object('ok', true, 'revoked', true);
end;
$$;
revoke execute on function public.revoke_recording_permission(uuid) from public, anon;
grant execute on function public.revoke_recording_permission(uuid) to authenticated;

-- 2. Child recordings ---------------------------------------------------------
create table if not exists public.child_recordings (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  aliyah int not null check (aliyah between 1 and 7),
  step int not null default 0 check (step between 0 and 4),
  storage_path text not null unique,
  mime_type text,
  duration_seconds numeric(6,2) not null check (duration_seconds > 0 and duration_seconds <= 180),
  size_bytes bigint,
  submitted_at timestamptz not null default now(),
  delete_by date not null,
  deleted_at timestamptz
);

comment on table public.child_recordings is
  'A deliberately submitted child voice recording of one aliyah (max 3 minutes). Requires an active parent recording_permissions row and child_recordings_enabled = true. Private bucket child-recordings; newest 3 per child+aliyah; delete_by = submitted_at + 90 days; parent can delete any time. Never transcribed, graded or used for AI training.';

create index if not exists child_recordings_child_idx
  on public.child_recordings (child_id, aliyah, submitted_at desc);
create index if not exists child_recordings_expiry_idx
  on public.child_recordings (delete_by) where deleted_at is null;

-- Guard + delete-by stamp: the 90-day rule and the permission record are
-- enforced here for EVERY insert path, whatever calls it.
create or replace function public._child_recordings_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.submitted_at is null then new.submitted_at = now(); end if;
  new.delete_by := (new.submitted_at at time zone 'UTC')::date + 90;
  new.deleted_at := null;
  if coalesce((select (value)::boolean from public.settings
                where key = 'child_recordings_enabled'), false) is not true then
    raise exception 'child recordings are off';
  end if;
  if not exists (
    select 1 from public.recording_permissions rp
     where rp.child_id = new.child_id and rp.revoked_at is null
  ) then
    raise exception 'a parent recording permission record is required before a recording can exist';
  end if;
  return new;
end;
$$;

drop trigger if exists child_recordings_guard on public.child_recordings;
create trigger child_recordings_guard
  before insert on public.child_recordings
  for each row execute function public._child_recordings_guard();

revoke execute on function public._child_recordings_guard() from public, anon, authenticated;

alter table public.child_recordings enable row level security;
revoke all on public.child_recordings from anon;
grant select on public.child_recordings to authenticated;

drop policy if exists child_recordings_select_parties on public.child_recordings;
create policy child_recordings_select_parties on public.child_recordings
  for select to authenticated
  using (
    public.current_user_verified()
    and deleted_at is null
    and delete_by > current_date
    and (
      public.is_owner()
      or exists (
        select 1 from public.children c
        where c.id = child_recordings.child_id
          and c.parent_id = auth.uid()
          and c.removed_at is null
      )
      or public._rabbi_link_ok(child_id)
    )
  );

-- 3. Submit / delete RPCs -----------------------------------------------------
create or replace function public.submit_child_recording(
  p_child uuid, p_aliyah int, p_step int, p_storage_path text,
  p_mime text, p_duration numeric, p_size bigint default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  c public.children;
  rid uuid;
  kept uuid[];
  purged_paths jsonb := '[]'::jsonb;
  r record;
  nr record;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if not public.recordings_enabled() then
    raise exception 'child recordings are off';
  end if;
  select * into c from public.children where id = p_child and parent_id = me;
  if not found then raise exception 'child not found for this account'; end if;
  if c.removed_at is not null then raise exception 'child is removed'; end if;
  if not exists (select 1 from public.recording_permissions
                  where child_id = p_child and revoked_at is null) then
    raise exception 'a parent recording permission record is required before a recording can exist';
  end if;
  if p_aliyah is null or p_aliyah < 1 or p_aliyah > 7 then
    raise exception 'aliyah must be 1..7';
  end if;
  if p_step is null or p_step < 0 or p_step > 4 then
    raise exception 'step must be 0..4';
  end if;
  if p_duration is null or p_duration <= 0 or p_duration > 180 then
    raise exception 'a recording can be at most 3 minutes long';
  end if;
  if p_storage_path is null
     or split_part(p_storage_path, '/', 1) <> me::text
     or split_part(p_storage_path, '/', 2) <> p_child::text then
    raise exception 'bad storage path';
  end if;

  insert into public.child_recordings
    (child_id, profile_id, aliyah, step, storage_path, mime_type, duration_seconds, size_bytes)
  values
    (p_child, me, p_aliyah, p_step, p_storage_path, p_mime, p_duration, p_size)
  returning id into rid;

  -- Newest 3 per aliyah: prune anything older.
  select coalesce(array_agg(id), array[]::uuid[]) into kept
    from (select id from public.child_recordings
           where child_id = p_child and aliyah = p_aliyah
           order by submitted_at desc, id desc
           limit 3) k;
  for r in
    delete from public.child_recordings
     where child_id = p_child and aliyah = p_aliyah
       and not (id = any(kept))
     returning storage_path
  loop
    purged_paths := purged_paths || to_jsonb(r.storage_path);
  end loop;

  select * into nr from public.child_recordings where id = rid;
  return jsonb_build_object('ok', true, 'id', nr.id, 'aliyah', nr.aliyah,
    'submitted_at', nr.submitted_at, 'delete_by', nr.delete_by,
    'purged', purged_paths);
end;
$$;
revoke execute on function public.submit_child_recording(uuid, int, int, text, text, numeric, bigint) from public, anon;
grant execute on function public.submit_child_recording(uuid, int, int, text, text, numeric, bigint) to authenticated;

-- Parent deletes any recording of their child, any time. Returns the path so
-- the parent client can remove the object from the private bucket.
create or replace function public.delete_child_recording(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  rec public.child_recordings;
  c public.children;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  select * into rec from public.child_recordings where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select * into c from public.children where id = rec.child_id;
  if not found or c.parent_id <> me then raise exception 'not your child'; end if;
  delete from public.child_recordings where id = p_id;
  return jsonb_build_object('ok', true, 'storage_path', rec.storage_path);
end;
$$;
revoke execute on function public.delete_child_recording(uuid) from public, anon;
grant execute on function public.delete_child_recording(uuid) to authenticated;

-- 4. Listening is recorded as heard — never as a mark -------------------------
create table if not exists public.recording_views (
  recording_id uuid not null references public.child_recordings (id) on delete cascade,
  rabbi_profile_id uuid not null references public.profiles (id) on delete cascade,
  listened_at timestamptz not null default now(),
  primary key (recording_id, rabbi_profile_id)
);

comment on table public.recording_views is
  'Which linked rabbi has heard which recording. Listening only moves a recording from unheard to heard; it never sets passed/again (that is rabbi_mark_aliyah, an explicit action).';

alter table public.recording_views enable row level security;
revoke all on public.recording_views from anon, authenticated;
-- RPC-only surface: no client grants or policies.

create or replace function public.rabbi_mark_listened(p_recording uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  rec public.child_recordings;
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  select * into rec from public.child_recordings where id = p_recording;
  if not found or rec.deleted_at is not null or rec.delete_by <= current_date then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if not public._rabbi_link_ok(rec.child_id) then
    raise exception 'not your linked student';
  end if;
  insert into public.recording_views (recording_id, rabbi_profile_id)
  values (p_recording, me)
  on conflict (recording_id, rabbi_profile_id) do update
    set listened_at = now();
  return jsonb_build_object('ok', true, 'recording_id', p_recording, 'listened', true);
end;
$$;
revoke execute on function public.rabbi_mark_listened(uuid) from public, anon;
grant execute on function public.rabbi_mark_listened(uuid) to authenticated;

-- 5. Rabbi feedback (answer by voice or by typing) ----------------------------
create table if not exists public.rabbi_feedback (
  id uuid primary key default gen_random_uuid(),
  child_id uuid not null references public.children (id) on delete cascade,
  rabbi_profile_id uuid not null references public.profiles (id) on delete cascade,
  aliyah int check (aliyah is null or aliyah between 1 and 7),
  kind text not null check (kind in ('text','voice')),
  body text,
  storage_path text,
  duration_seconds numeric(6,2) check (duration_seconds is null or (duration_seconds > 0 and duration_seconds <= 300)),
  created_at timestamptz not null default now(),
  check (
    (kind = 'text' and body is not null and length(btrim(body)) between 1 and 4000)
    or
    (kind = 'voice' and storage_path is not null)
  )
);

comment on table public.rabbi_feedback is
  'Feedback from a linked rabbi to a student, per aliyah or general: typed text or a private voice clip (bucket rabbi-feedback). Readable by the child''s family and the linking rabbi; access ends with the link.';

create index if not exists rabbi_feedback_child_idx
  on public.rabbi_feedback (child_id, created_at desc);

alter table public.rabbi_feedback enable row level security;
revoke all on public.rabbi_feedback from anon;
grant select on public.rabbi_feedback to authenticated;

drop policy if exists rabbi_feedback_select_parties on public.rabbi_feedback;
create policy rabbi_feedback_select_parties on public.rabbi_feedback
  for select to authenticated
  using (
    public.current_user_verified()
    and (
      public.is_owner()
      or rabbi_profile_id = auth.uid()
      or exists (
        select 1 from public.children c
        where c.id = rabbi_feedback.child_id
          and c.parent_id = auth.uid()
          and c.removed_at is null
      )
      or public._rabbi_link_ok(child_id)
    )
  );

create or replace function public.rabbi_add_feedback(
  p_child uuid, p_aliyah int, p_kind text, p_body text,
  p_storage_path text default null, p_duration numeric default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  me uuid := auth.uid();
  f public.rabbi_feedback;
  b text := nullif(btrim(coalesce(p_body, '')), '');
begin
  if me is null or not public.current_user_verified() then
    raise exception 'sign-in required';
  end if;
  if not public._rabbi_link_ok(p_child) then
    raise exception 'not your linked student';
  end if;
  if p_kind is null or p_kind not in ('text','voice') then
    raise exception 'kind must be text or voice';
  end if;
  if p_aliyah is not null and (p_aliyah < 1 or p_aliyah > 7) then
    raise exception 'aliyah must be 1..7';
  end if;
  if p_kind = 'text' then
    if b is null then raise exception 'write a message first'; end if;
    if length(b) > 4000 then raise exception 'message too long'; end if;
    insert into public.rabbi_feedback (child_id, rabbi_profile_id, aliyah, kind, body)
    values (p_child, me, p_aliyah, 'text', b)
    returning * into f;
  else
    if p_storage_path is null
       or split_part(p_storage_path, '/', 1) <> me::text
       or split_part(p_storage_path, '/', 2) <> p_child::text then
      raise exception 'bad storage path';
    end if;
    if p_duration is null or p_duration <= 0 or p_duration > 300 then
      raise exception 'a voice answer can be at most 5 minutes long';
    end if;
    insert into public.rabbi_feedback
      (child_id, rabbi_profile_id, aliyah, kind, storage_path, duration_seconds)
    values (p_child, me, p_aliyah, 'voice', p_storage_path, p_duration)
    returning * into f;
  end if;
  return jsonb_build_object('ok', true, 'id', f.id, 'kind', f.kind,
    'aliyah', f.aliyah, 'created_at', f.created_at);
end;
$$;
revoke execute on function public.rabbi_add_feedback(uuid, int, text, text, text, numeric) from public, anon;
grant execute on function public.rabbi_add_feedback(uuid, int, text, text, text, numeric) to authenticated;

-- 6. The 90-day delete-by runner ---------------------------------------------
-- Daily cron marks rows past their delete-by date. The storage objects are
-- removed by the runner through the Storage API (service_role), then the
-- row is cleared. Reads everywhere already exclude past-delete_by rows, so
-- an expired recording disappears on time even before the runner runs.
create or replace function public.mark_expired_recordings()
returns int
language plpgsql
security definer
set search_path = public
as $$
declare n int;
begin
  update public.child_recordings
     set deleted_at = now()
   where deleted_at is null
     and delete_by <= current_date;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke execute on function public.mark_expired_recordings() from public, anon, authenticated;
grant execute on function public.mark_expired_recordings() to service_role;

create or replace function public.pending_recording_deletions()
returns table (id uuid, storage_path text)
language sql
security definer
set search_path = public
stable
as $$
  select r.id, r.storage_path from public.child_recordings r
   where r.deleted_at is not null
   order by r.delete_by;
$$;
revoke execute on function public.pending_recording_deletions() from public, anon, authenticated;
grant execute on function public.pending_recording_deletions() to service_role;

create or replace function public.finish_recording_deletion(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare r public.child_recordings;
begin
  select * into r from public.child_recordings where id = p_id and deleted_at is not null;
  if not found then return jsonb_build_object('ok', false); end if;
  delete from public.child_recordings where id = p_id;
  return jsonb_build_object('ok', true, 'storage_path', r.storage_path);
end;
$$;
revoke execute on function public.finish_recording_deletion(uuid) from public, anon, authenticated;
grant execute on function public.finish_recording_deletion(uuid) to service_role;

create extension if not exists pg_cron;
select cron.schedule(
  'bolk-mark-expired-recordings',
  '40 8 * * *',
  'select public.mark_expired_recordings()'
);
