# Book of Life Kids — read me first

This repo is the single production home for **bookoflifekids.com** (owner decision, 2026-12-22): the website (GitHub Pages), the Supabase Edge Functions, and the database change record. The vault repo (syustay-cell/book-of-life-kids) keeps engines and masters only — there is no second copy of the site.

- Live site: https://bookoflifekids.com
- The plan that governs all the work: [the-system-plan.pdf](the-system-plan.pdf) — "The System — One Plan for Every Project"
- Backend tree: [supabase/README.md](supabase/README.md)

## Current state (2026-12-22)

- Site live on GitHub Pages; cache stamp 20261221w.
- Stripe webhook **v4 live and proven end to end**; create-checkout live; welcome-email built, **not deployed** (waits on the dashboard sitting below).
- Personalization chain test-proven: order → generated personalized book → held → released only through the Detective gate.
- **Trace dot gaps (candidate, branch `trace-dot-gaps`, NOT live):** dot placement only — wide gaps inside a stroke are filled and every stroke tip gets a dot; tracing rules unchanged. Goes to Serg's finger test; the trace stays unfrozen until he passes.
- Membership, gifting, and the Three-Child Deal are live. Prices are the owner's — never change them without him.
- Classroom trace (stamp w) is live and **awaiting the owner's finger test** — it is not frozen, and nobody touches the trace code without his word.
- Cursor reads this repo (agent session "Book of Life repo"). Advisors work from the live site + this repo only.

## Working checklist

- [ ] Owner's finger test on the trace → freeze the trace on his pass
- [ ] Modern-look audit C1–C6 — prepared, awaiting the owner's approval; no redesign ships before it
- [ ] Stripe dashboard sitting: add checkout.session.expired + invoice.paid events, branding, PayPal on, free-month coupon, Resend key → then deploy welcome-email
- [ ] Detective two-account signed-in pass (free test account + owner) — still owed
- [ ] Phase 2 classroom port: Symbols Class + blue shading ride this window
- [ ] GitHub Support history-erasure filing — awaiting the owner's go
- [ ] Trace dot gaps: harness green (27/27 letters, 0 stranded), then Serg's finger test → freeze the trace on his pass

## Standing rules (short form)

- No parallel tracks: a fix deletes what it replaces, in the same change.
- Privacy law: no child information anywhere before login.
- B"H (ב״ה) top-right on every page and printout.
- Nothing counts as built until it is committed here and verified live.

*Kept current as work lands — update the state and checklist in the same commit as the work they describe.*
