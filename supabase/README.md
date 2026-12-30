# Supabase — Book of Life Kids (production home)

This repo is the single production home for the website, the Edge Functions,
and the database change record (owner decision, 2026-12-22). The vault repo
(syustay-cell/book-of-life-kids) keeps engines and masters only.

## functions/
- `stripe-webhook/index.ts` — LIVE (v4, deployed 2026-12-22): memberships,
  gifts, takeover, referral credit, personalization queueing.
- `create-checkout/index.ts` — LIVE (deployed 2026-12-21): server-side pricing
  for family / gift / takeover checkout sessions.
- `welcome-email/index.ts` — built 2026-12-21, NOT yet deployed (waits on the
  Resend key paste + Database Webhook setup; see its runbook in the goal files).

## migrations/
The as-applied SQL record, in date order, copied from the dated build files
on 2026-12-22. A rebuild applies them in filename order. Known caveat (both
advisors, 2026-12-22): this is the historical record, not yet a reconciled
Supabase CLI migration chain — the live database is the truth, and the formal
baseline reconciliation is a separate, planned project. Never edit a file that
has already been applied to the live database; add a new dated file instead.

## Phase 1 rabbi dashboard migrations (2026-12-24, CANDIDATE — not yet applied)
- `20261224-01-rabbi-scoped-access.sql` — F10: a rabbi reads NO full child row;
  `_rabbi_link_ok()` is the live gate (verified + current rabbi + accepted link
  + child not removed).
- `20261224-02-bar-mitzvah-track.sql` — one Bar Mitzvah track per child
  (confirmed reading Parasha/ceremony date by the Rabbi; browser suggestion
  kept separate; readiness mark). `birth_parsha` stays on `children`.
- `20261224-03-aliyah-progress.sql` — per-aliyah step 0..4, child mark
  (Golden Key session sync) and Rabbi mark (explicit only; listening never
  marks).
- `20261224-04-rabbi-codes.sql` — the Rabbi's family code (names the Rabbi
  only; replace/revoke), parent lookup/request/end-link RPCs, and
  `rabbi_links` insert policy narrowed to owner rescue only.
- `20261224-05-recordings.sql` — recordings machinery BUILT BUT OFF
  (`settings.child_recordings_enabled = false`): parent permission record,
  private recordings table (3-minute cap, newest 3 per aliyah, 90-day
  delete-by, parent delete anytime), listening views, typed/voice feedback,
  daily expired-row marking.
- `20261224-06-rabbi-dashboard.sql` — `rabbi_dashboard()` scoped read path +
  Storage policies for private buckets `child-recordings` and
  `rabbi-feedback`.
- Deploy note: create both buckets DASHBOARD-SIDE with Public = OFF before
  applying 06. Leave `child_recordings_enabled` false until the privacy page
  is live and Serg has spoken with the Rabbi.

## migrations/
The as-applied SQL record, in date order, copied from the dated build files
on 2026-12-22. A rebuild applies them in filename order. Known caveat (both
advisors, 2026-12-22): this is the historical record, not yet a reconciled
Supabase CLI migration chain — the live database is the truth, and the formal
baseline reconciliation is a separate, planned project. Never edit a file that
has already been applied to the live database; add a new dated file instead.
