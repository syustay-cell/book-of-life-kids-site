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
