-- welcome-email guard columns (2026-12-21, Serg's automatic-welcome
-- ruling): profiles.welcomed_at is the exactly-once stamp for the
-- welcome email. The welcome-email Edge Function claims a row by
-- flipping welcomed_at from NULL to now() in one conditional UPDATE —
-- only the caller that wins that flip may send — and stores the
-- Resend message id in welcome_email_id for the audit trail. If the
-- send fails after the claim, the function sets welcomed_at back to
-- NULL so a webhook retry can try again. No new table, no RLS change:
-- both columns ride the existing profiles policies, and only the
-- service_role function writes them.
alter table public.profiles
  add column if not exists welcomed_at timestamptz;
alter table public.profiles
  add column if not exists welcome_email_id text;

comment on column public.profiles.welcomed_at is
  'When the automatic welcome email was claimed/sent by the welcome-email function. NULL = not yet welcomed.';
comment on column public.profiles.welcome_email_id is
  'Resend message id of the welcome email, for audit and support lookups.';

-- Manual re-welcome for one account (rare: the function was killed
-- mid-send after claiming, or Serg asks for a re-send). Clearing the
-- stamp and re-firing the webhook — or simply updating any column is
-- NOT enough; the webhook fires on INSERT only — so re-send by hand:
--   update public.profiles set welcomed_at = null, welcome_email_id = null
--    where email = '<the account email>';
-- then invoke the function once with the webhook payload shape, or
-- accept that only NEW signups are welcomed (the standing behavior).
