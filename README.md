# Book of Life Kids — read me first

This repo is the single production home for **bookoflifekids.com** (owner decision, 2026-12-22): the website (GitHub Pages), the Supabase Edge Functions, and the database change record. The vault repo (syustay-cell/book-of-life-kids) keeps engines and masters only — there is no second copy of the site.

- Live site: https://bookoflifekids.com
- The plan that governs all the work: "The System — One Plan for Every Project" (owner master copy; removed from the public site repo in PR #27)
- Backend tree: [supabase/README.md](supabase/README.md)

## Current state (2026-12-22)

- Site live on GitHub Pages; cache stamp 20261221w.
- Stripe webhook **v4 live and proven end to end**; create-checkout live; welcome-email built, **not deployed** (waits on the dashboard sitting below).
- **F1 tier gate (approved in the 2026-12-24 sweep; checker read passed; code merged — live apply of the migration + webhook deploy still pending the database seat):** full-book generation never queues for a $10 Member cycle — the webhook's membership queue paths (family checkout, renewal) skip non-Plus cycles unless the profile role is `owner`; the $15 one-time book arm passes `p_tier = null` and is never gated; `supabase/migrations/20261222-03-personalization-tier-gate.sql` adds the same gate at queue time. The runner requirement below is part of the gate.
- Personalization chain test-proven: order → generated personalized book → held → released only through the Detective gate.
- **Your Books** (delivery UI) in the family account panel: built on branch `delivery-ui` (2026-12-22) — module `bolk-books.js`, loaded right after `bolk-auth.js` on the 4 panel pages (index, books, classroom, membership). Lists only the signed-in family's released personalized books; opens each with a 5-minute signed link to the private bucket. Awaits Claude's check and the live walktest3/owner fixture drive; **not merged, not live**. Child removal is now restorable (2026-12-23): `remove_child`/`restore_child` in `supabase/migrations/20261223-03-child-removal-soft.sql` keep the child record 30 days, pause the Golden Key, and never erase or orphan paid books (`personalized_books.child_id` is SET NULL, not cascade); removed children show under "Recently removed" with a Restore button in the account panel. Migration is a candidate — apply it live before this branch ships.
- Membership, gifting, and the Three-Child Deal are live. Prices are the owner's — never change them without him.
- Classroom trace (stamp w) is live and **awaiting the owner's finger test** — it is not frozen, and nobody touches the trace code without his word.
- Cursor reads this repo (agent session "Book of Life repo"). Advisors work from the live site + this repo only.

## Working checklist

- [ ] Owner's finger test on the trace → freeze the trace on his pass
- [ ] Modern-look audit C1–C6 — prepared, awaiting the owner's approval; no redesign ships before it
- [ ] Stripe dashboard sitting: add checkout.session.expired + invoice.paid events, branding, PayPal on, free-month coupon, Resend key → then deploy welcome-email
- [ ] Your Books delivery UI — Claude's check, then the live fixture drive (released lists + opens, owner blind, held invisible, cleanup) and the remove/restore-child proof; then apply `20261223-03-child-removal-soft.sql` before merging to main
- [ ] Phase 2 classroom port: Symbols Class + blue shading ride this window
- [ ] GitHub Support history-erasure filing — awaiting the owner's go
- [ ] F1 tier gate: deploy stripe-webhook + apply `20261222-03-personalization-tier-gate.sql` (code merged 2026-12-24; live apply pending the database seat). **Hard requirement:** the future automated runner must re-check the same gate before claiming a job (membership cycle = tier `plus` or role `owner`; tier null = one-time book arm).

## Standing rules (short form)

- No parallel tracks: a fix deletes what it replaces, in the same change.
- Privacy law: no child information anywhere before login.
- B"H (ב״ה) top-right on every page and printout.
- Nothing counts as built until it is committed here and verified live.

*Kept current as work lands — update the state and checklist in the same commit as the work they describe.*
