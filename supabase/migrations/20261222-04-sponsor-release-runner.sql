-- ============================================================================
-- Sponsor release runner — database half (2026-12-22)
--
-- public.run_daily_sponsor_release(jsonb) already exists (20261220-03) but
-- had no caller. This migration adds the hourly wrapper and pg_cron job.
--
-- Serg's rule: empty pool = no release, the meter does not move.
--
-- Standing rule: every new function ends with explicit REVOKE FROM PUBLIC
-- plus narrow GRANT(s) only.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- run_sponsor_release_daily() — service_role cron entrypoint.
-- No-ops unless the current hour in America/New_York is 8 (the job is
-- scheduled hourly; the wrapper gates the real run to 8 AM ET).
-- Builds p_books from settings.sponsor_release_candidates when set, else
-- derives from settings.current_parsha_name as
--   [{book_key: lower(parsha)||'-5-12', lane:'5-12'},
--    {book_key: lower(parsha)||'-0-5', lane:'0-5'}].
-- Calls run_daily_sponsor_release and discards returned rows (email is a
-- separate build; assignments wait un-emailed by design).
-- ---------------------------------------------------------------------------
create or replace function public.run_sponsor_release_daily()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  books jsonb;
  parsha text;
  _discard record;
begin
  if extract(hour from (now() at time zone 'America/New_York')) <> 8 then
    return;
  end if;

  select value into books
    from public.settings
   where key = 'sponsor_release_candidates';

  if books is null or jsonb_typeof(books) <> 'array' or jsonb_array_length(books) = 0 then
    select nullif(trim(both '"' from value::text), '') into parsha
      from public.settings
     where key = 'current_parsha_name';

    if parsha is null or length(parsha) = 0 then
      return;
    end if;

    parsha := lower(parsha);
    books := jsonb_build_array(
      jsonb_build_object('book_key', parsha || '-5-12', 'lane', '5-12'),
      jsonb_build_object('book_key', parsha || '-0-5', 'lane', '0-5')
    );
  end if;

  for _discard in
    select * from public.run_daily_sponsor_release(books)
  loop
    null;
  end loop;
end;
$$;

revoke execute on function public.run_sponsor_release_daily() from public;
grant execute on function public.run_sponsor_release_daily() to service_role;

-- ---------------------------------------------------------------------------
-- pg_cron: hourly tick on the wrapper (8 AM ET enforced inside the function).
-- ---------------------------------------------------------------------------
create extension if not exists pg_cron;

do $$
declare
  jid int;
begin
  for jid in
    select jobid from cron.job where jobname = 'bolk-sponsor-release-daily'
  loop
    perform cron.unschedule(jid);
  end loop;
end $$;

select cron.schedule(
  'bolk-sponsor-release-daily',
  '0 * * * *',
  $$select public.run_sponsor_release_daily();$$
);