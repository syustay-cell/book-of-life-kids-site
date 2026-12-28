// =====================================================================
// F1 TIER GATE (2026-12-22, Code Detective sweep 1) — approved in the
// 2026-12-24 sweep; ported onto the current webhook by hand (the
// candidate branch predated the v4 follow-up patch, so its gate was
// re-applied to this file's newer arms, same semantics):
// Full-book generation must never queue for a $10 Member cycle:
//   * the membership queue paths (checkout.session.completed family arm,
//     invoice.paid renewal) queue ONLY when the membership tier is
//     'plus' or the profile role is 'owner' (profileIsOwner below);
//   * the $15 one-time BOOK arm (recordBookJob) is NOT a membership
//     cycle: it records the cycle with p_tier = null and is never gated;
//   * the database enforces the same rule in queue_personalization_job()
//     (migration 20261222-03-personalization-tier-gate.sql).
// =====================================================================
// stripe-webhook — Stripe → memberships sync (v4 + webhook follow-up, 2026-12-23)
// WEBHOOK FOLLOW-UP PATCH (candidate, not deployed; builds on live main):
//   (a) a gift's 12-month limit is the gifts table's own rule; nothing
//       here changes activate_gift().
//   (b) a canceled family keeps access to the end of the period it PAID
//       for; a period whose invoice was never paid gives nothing. Access
//       checks treat canceled + future current_period_end as live.
//   (c) box count: a paid cycle queues books ONLY for the boxes on the
//       subscription. bolk_box_child_ids names the children. If it names
//       a different number than was paid for, the order is recorded as
//       failed for a person to fix, never guessed or dropped.
//   (d) save the gift-box shipping address (gift_ship_to, server only).
//   (e) carry the saved address into renewals (membership_ship_to, with
//       the last saved cycle as fallback).
// v4 = v3 + the order-time personalization QUEUE branch
// (personalization-generator-2026-12-22/INTERFACE.md, piece (b), as
// reconciled with the generator's BUILD-NOTE 2026-12-22). EVERY v3
// path — family / gift / takeover / legacy Payment Link,
// subscription.updated/deleted, invoice.payment_failed,
// checkout.session.expired — is preserved byte-for-byte; the v3→v4
// diff is additions only, plus this header.
// What v4 adds:
//   checkout.session.completed  -> after the v3 membership work, a paid
//                                  FAMILY order (kind family / takeover
//                                  / legacy subscription session — never
//                                  a gift) also queues generation
//   invoice.paid (billing_reason = subscription_cycle only)
//                               -> a renewal is a new cycle: queue
//                                  generation for the family's children
// AS-BUILT INVOCATION (BUILD-NOTE): the generator is a Python CLI
// (generate.py) that runs in OUR workspace — there is NO endpoint to
// POST to and this function never calls it. The webhook RECORDS the
// invocation: one row in public.personalization_jobs (status 'queued')
// whose payload is EXACTLY the generator's family input shape
// ({order_id, children:[{child_id, child_name, birthdate, lane,
// birth_parsha, book_id}]}), written by queue_personalization_job().
// A runner on our side (RUNBOOK.md) claims queued rows, runs
// generate.py, uploads the PDFs, and ingests the results. An earlier
// draft of v4 POSTed to a GENERATOR_URL with a shared secret and took
// a result callback on this URL; that design was REPLACED before
// delivery when the generator landed as a local CLI — no trace of it
// remains in this file.
// FAILURE ISOLATION (contract law): the queue branch runs in its own
// try/catch AFTER the membership work, records its failures on the
// cycle row (record_invocation_failure), and can never throw into the
// membership path or change the 200 Stripe receives.
// =====================================================================
// (v3 header continues below, unchanged)
// stripe-webhook — Stripe → memberships sync (v3, 2026-12-21)
// The memberships table was designed for exactly this writer
// ("Written ONLY by the owner (or, later, by a Stripe webhook
// running as service_role)"). Events handled:
//   checkout.session.completed    -> activate the buyer's membership;
//                                    gift sessions fund the gift row
//                                    (activate_gift) and NEVER upsert a
//                                    membership; takeover sessions upsert
//                                    the receiver's own row, then close
//                                    the gift (finalize_takeover)
//   checkout.session.expired      -> mark an unpaid gift checkout expired
//                                    (endpoint must be subscribed to this
//                                    event — see RUNBOOK.md §4)
//   customer.subscription.updated -> keep status + period end true
//   customer.subscription.deleted -> canceled
//   invoice.payment_failed        -> past_due
// The buyer is matched to a site account by the email they used at
// checkout (their auth account email). One row per profile, upserted.
// Sessions stamped by create-checkout carry metadata.bolk_kind
// (family | gift | takeover). Sessions with NO bolk_kind (the existing
// Payment Links) keep the exact v2 behavior — that fall-through is
// load-bearing (Serg's live $10 subscription arrived that way).
// Secrets (Supabase Edge Function secrets): STRIPE_SECRET_KEY,
// STRIPE_WEBHOOK_SECRET. SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are
// provided by the platform. JWT verification: OFF (Stripe calls it).
// v4 needs NO new secrets: the generator is invoked by queue row, not
// by network call (see the v4 header).
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";
import { HDate, getSedra } from "npm:@hebcal/core@5";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  apiVersion: "2024-06-20",
  httpClient: Stripe.createFetchHttpClient(),
});
const cryptoProvider = Stripe.createSubtleCryptoProvider();
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

// =====================================================================
// PERSONALIZATION QUEUE (v4) — everything in this section is new;
// nothing in the v3 code below it was changed.
// =====================================================================

// PACKAGE RESOLUTION — the webhook computes each child's book_id at
// trigger time: the CURRENT cycle's package for the child's lane
// (agreed contract, INTERFACE.md). The registry (Content's books.json)
// today holds exactly two packages, both lane '5-12':
// 'vayechi-5-12' and 'vayigash-5-12'. The cycle's book rotates with
// the weekly Parsha, so the live mapping is a SETTING, not a constant:
// public.settings key 'personalization_packages', value a JSON object
// {lane: book_id}. The constant below is only the fallback for when
// the setting is absent — it names the package that was current when
// v4 was written (the Vayechi cycle). Content owns the registry; the
// Sunday rotation updates the setting (RUNBOOK.md). A lane with no
// package is a 'source package' failure for that child — recorded,
// never guessed.
const FALLBACK_PACKAGE_BY_LANE: Record<string, string> = {
  "5-12": "vayechi-5-12",
};


// ---------------------------------------------------------------------
// WEBHOOK FOLLOW-UP (2026-12-23) — box selection + shipping helpers
// ---------------------------------------------------------------------
// How many boxes are paid for is read from the subscription's own lines,
// so it stays right when a plan is changed by hand in Stripe. WHICH
// children get them comes from bolk_box_child_ids (family checkout).
type BoxSelection = { count: number; childIds: string[] };

function boxSelection(sub: Stripe.Subscription): BoxSelection {
  let count = 0;
  for (const it of sub.items.data) {
    const id = it.price?.id ?? "";
    const cents = it.price?.unit_amount ?? 0;
    if (id === DEAL_PRICE_ID) count += 3;
    else if (it.price?.product !== PLUS_PRODUCT_ID || PLUS_HOUSE_PRICE_IDS.has(id)) continue;
    // Three children and up are one monthly line: the deal, plus $33 a child.
    else if (it.price?.recurring?.interval !== "year" && cents >= 9900) {
      count += 3 + Math.max(0, Math.round((cents - 10000) / 3300));
    } else count += it.quantity ?? 1;
  }
  const childIds = (sub.metadata?.bolk_box_child_ids || "")
    .split(",").map((x) => x.trim()).filter(Boolean);
  return { count, childIds };
}

type ShippingInfo = {
  name: string | null;
  address: Record<string, unknown> | null;
  shipTo: Record<string, unknown> | null;
};

function shipToFromSaved(
  name: string | null, address: unknown,
): Record<string, unknown> | null {
  if (!address || typeof address !== "object") return null;
  const a = address as Record<string, unknown>;
  return {
    ship_name: name || "",
    address1: a.line1 || "",
    address2: a.line2 || "",
    city: a.city || "",
    state: a.state || "",
    postal_code: a.postal_code || "",
    country: a.country || "",
  };
}

// Read shipping from the paid checkout session. Newer API versions moved
// the details under collected_information.
function shippingFromSession(s: Stripe.Checkout.Session): ShippingInfo {
  const ship = (s as unknown as {
    collected_information?: { shipping_details?: typeof s.shipping_details };
  }).collected_information?.shipping_details || s.shipping_details;
  // Only a real shipping address counts. The billing address is often just
  // a country and postal code, and on a gift it is the giver's own.
  const address = ship?.address?.line1
    ? (ship.address as unknown as Record<string, unknown>) : null;
  const name = address ? ship?.name || null : null;
  return { name, address, shipTo: shipToFromSaved(name, address) };
}

const NO_SHIPPING: ShippingInfo = { name: null, address: null, shipTo: null };

// Saved addresses live in tables no browser can read: a gift row is
// visible to both giver and receiver, and an address must not be.
async function savedShipping(
  table: "gift_ship_to" | "membership_ship_to", key: string, id: string,
): Promise<ShippingInfo> {
  const { data, error } = await admin.from(table)
    .select("ship_name, ship_address").eq(key, id).maybeSingle();
  if (error) throw error;
  if (!data?.ship_address) return NO_SHIPPING;
  const name = (data.ship_name as string) || null;
  const address = data.ship_address as Record<string, unknown>;
  return { name, address, shipTo: shipToFromSaved(name, address) };
}

// Save the ship-to beside the membership so renewals carry it (e).
async function saveMembershipShipping(profileId: string, ship: ShippingInfo): Promise<void> {
  if (!ship.address) return;
  const { error } = await admin.from("membership_ship_to").upsert({
    profile_id: profileId, ship_name: ship.name, ship_address: ship.address,
    updated_at: new Date().toISOString(),
  }, { onConflict: "profile_id" });
  if (error) throw error;
}

async function packageByLane(): Promise<Record<string, string>> {
  const map: Record<string, string> = { ...FALLBACK_PACKAGE_BY_LANE };
  const { data, error } = await admin.from("settings")
    .select("value").eq("key", "personalization_packages").maybeSingle();
  // A failed read must not fall back: that could make last week's book.
  if (error) throw error;
  const v = data?.value as Record<string, unknown> | null;
  if (v && typeof v === "object") {
    for (const [lane, book] of Object.entries(v)) {
      if (typeof book === "string" && book) map[lane] = book;
    }
  }
  return map;
}

// ---------------------------------------------------------------------
// BIRTH PARSHA — ported from the site's finder, which is the single
// source of truth this mirrors: birthday.html, computeWithLibrary()
// (site mirror: github-repo/birthday.html). The rules, copied exactly:
//   * Hebrew date = the Gregorian birth date, +1 day when the child
//     was born after sunset (children.born_after_sunset).
//   * The birth Parsha is the reading for the Shabbat of the birth
//     week on the DIASPORA schedule: getSedra(year, false).lookup().
//   * A name counts as a REGULAR weekly Parsha iff it is one of the
//     names the finder tests against — the keys of
//     content/birthday-teachings.js (the 54 parshiyot, in @hebcal/core
//     transliteration). Festival weeks return a holiday reading
//     instead (e.g. "Pesach VII"), which is not in the set, so the
//     finder steps forward one week at a time (up to 5) until a
//     regular Parsha is found.
// Port choice: the SAME library does the calendar work on both sides
// (@hebcal/core v5 — the page imports @hebcal/core@5 from CDN; this
// function imports npm:@hebcal/core@5), so no Parsha table data is
// ported at all. The only client-side data the algorithm touches is
// the teachings key set, ported below as the constant it reduces to.
// If the teachings file ever gains/loses a key, this set must change
// with it — the finder remains the source of truth. The generator
// passes the value through verbatim and validates lane only
// (BUILD-NOTE), so this computation is the only one that exists.
// Returns the display string the site itself stores/joins with " & "
// (doubled parshiyot), or null when no regular Parsha is found.
// ---------------------------------------------------------------------
const REGULAR_PARSHA_NAMES = new Set<string>([
  "Bereshit", "Noach", "Lech-Lecha", "Vayera", "Chayei Sara", "Toldot",
  "Vayetzei", "Vayishlach", "Vayeshev", "Miketz", "Vayigash", "Vayechi",
  "Shemot", "Vaera", "Bo", "Beshalach", "Yitro", "Mishpatim", "Terumah",
  "Tetzaveh", "Ki Tisa", "Vayakhel", "Pekudei", "Vayikra", "Tzav",
  "Shmini", "Tazria", "Metzora", "Achrei Mot", "Kedoshim", "Emor",
  "Behar", "Bechukotai", "Bamidbar", "Nasso", "Beha'alotcha", "Sh'lach",
  "Korach", "Chukat", "Balak", "Pinchas", "Matot", "Masei", "Devarim",
  "Vaetchanan", "Eikev", "Re'eh", "Shoftim", "Ki Teitzei", "Ki Tavo",
  "Nitzavim", "Vayeilech", "Ha'azinu", "Vezot Haberakhah",
]);

function birthParshaFor(birthDateISO: string, bornAfterSunset: boolean): string | null {
  const parts = birthDateISO.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return null;
  // Noon-anchored UTC: the finder builds a local-midnight Date in the
  // visitor's browser; Deno runs in UTC, so anchor at noon UTC to keep
  // the Gregorian day unambiguous (the site noon-anchors dates the
  // same way elsewhere, e.g. laneFor's 'T12:00:00').
  const adj = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12));
  if (bornAfterSunset) adj.setUTCDate(adj.getUTCDate() + 1);
  const hd = new HDate(adj);
  const regularNames = (lk: { parsha?: string[] } | null | undefined): string[] | null => {
    const names = (lk && lk.parsha) || [];
    return names.some((n) => REGULAR_PARSHA_NAMES.has(n)) ? names.slice() : null;
  };
  let parshaNames = regularNames(getSedra(hd.getFullYear(), false).lookup(hd)) || [];
  let probe = hd;
  for (let step = 0; step < 5 && parshaNames.length === 0; step++) {
    const gNext = probe.greg();
    gNext.setDate(gNext.getDate() + 7);
    probe = new HDate(gNext);
    parshaNames = regularNames(getSedra(probe.getFullYear(), false).lookup(probe)) || [];
  }
  return parshaNames.length ? parshaNames.join(" & ") : null;
}

// One generatable child of the payload, or the named reason she
// cannot be generated. Failure classes are the generator's own
// (BUILD-NOTE): 'validation: …' (no birth date / no birth Parsha —
// missing is a failure, never a guess) and 'source package: …' (no
// package registered for her lane). Ungeneratable children are NOT
// put in the generator payload; their book rows are recorded 'failed'
// with the reason (the hold-with-notice).
type GenChild = {
  child_id: string; child_name: string; birthdate: string;
  lane: string; birth_parsha: string; book_id: string;
  storage_path: string;
};
type GenFailure = {
  child_id: string; book_slug: string; child_name: string; reason: string;
};

// A paid order that needs a person to say which children it is for.
class BoxMismatch extends Error {}

async function assembleGenChildren(
  profileId: string, cycleId: string, box: BoxSelection,
): Promise<{ ready: GenChild[]; failed: GenFailure[] }> {
  const ready: GenChild[] = [];
  const failed: GenFailure[] = [];
  const packages = await packageByLane();
  const { data: kids, error } = await admin.from("children")
    .select("id, name, birth_date, born_after_sunset, lane, removed_at")
    .eq("parent_id", profileId).eq("is_parent", false)
    .order("created_at");
  if (error) throw error;
  // (c) the box count: queue ONLY the children whose boxes were paid for.
  // A child named on the order still counts after being removed from the
  // account: that box is paid for. With no names, only current children do.
  let kidRows = (kids || []).filter((k) => box.childIds.length || !k.removed_at);
  if (box.childIds.length) {
    const named = kidRows.filter((k) => box.childIds.includes(k.id as string));
    if (box.childIds.length !== box.count || named.length !== box.count) {
      throw new BoxMismatch(
        `${box.count} paid boxes, ${box.childIds.length} children named on the order, ` +
        `${named.length} of them on the account: set bolk_box_child_ids on the ` +
        "subscription, then resend this event");
    }
    kidRows = named;
  } else if (kidRows.length !== box.count) {
    // No names on the order (a takeover, a legacy link, or a plan changed
    // by hand): never guess which child a paid box is for.
    throw new BoxMismatch(
      `${box.count} paid boxes, ${kidRows.length} children, none named on the order: ` +
      "set bolk_box_child_ids on the subscription, then resend this event");
  }
  for (const k of kidRows) {
    const bookId = packages[k.lane as string] || "";
    if (!bookId) {
      failed.push({
        child_id: k.id, book_slug: "", child_name: k.name,
        reason: `source package: no package registered for lane ${k.lane}`,
      });
      continue;
    }
    if (!k.birth_date) {
      failed.push({
        child_id: k.id, book_slug: bookId, child_name: k.name,
        reason: "validation: no birth_date on the child profile — birth Parsha cannot be computed",
      });
      continue;
    }
    const bp = birthParshaFor(k.birth_date as string, !!k.born_after_sunset);
    if (!bp) {
      failed.push({
        child_id: k.id, book_slug: bookId, child_name: k.name,
        reason: "validation: no regular birth Parsha found for the birth date",
      });
      continue;
    }
    ready.push({
      child_id: k.id,
      child_name: k.name,               // verbatim, as profiled (contract)
      birthdate: k.birth_date as string,
      lane: k.lane as string,
      birth_parsha: bp,
      book_id: bookId,
      storage_path: `personalization/${profileId}/${k.id}/${cycleId}/${bookId}.pdf`,
    });
  }
  return { ready, failed };
}

// recordBookJob — the ONE-TIME single-book branch (Serg, 2026-12-22:
// the $15 personalized book). Same laws as recordGenerationJob: an
// order that cannot be made is recorded and answered 200; an order
// that could not be SAVED is recorded if possible, then thrown, so
// Stripe retries it. Idempotent (the cycle id is the checkout session
// id; queue_personalization_job returns the existing job, and revives
// a cycle whose queueing failed). The book lands
// HELD for the Detective. The purchased package comes from the
// session metadata — create-checkout only sells packages the
// generator has registered, and the child is re-read here and must
// belong to the buying profile.
async function recordBookJob(s: Stripe.Checkout.Session): Promise<void> {
  const profileId = (s.metadata?.bolk_profile_id || "") as string;
  const childId = (s.metadata?.bolk_child_id || "") as string;
  const pkg = (s.metadata?.bolk_package || "") as string;
  const cycleId = s.id;
  // F1: the book arm is not a membership cycle — it never reads a
  // membership tier, so every record it writes carries p_tier = null
  // and the tier gate never applies to a bought book.
  const tier: string | null = null;
  try {
    const { data: kid, error } = await admin.from("children")
      .select("id, name, birth_date, born_after_sunset, lane")
      .eq("id", childId).eq("parent_id", profileId).eq("is_parent", false)
      .maybeSingle();
    if (error) throw error;
    const fail = async (reason: string) => {
      console.error("personalization (book):", reason, cycleId);
      // The cycle row comes first: record_book_result needs it.
      const { error: cErr } = await admin.rpc("record_invocation_failure", {
        p_cycle_id: cycleId, p_profile_id: profileId, p_tier: tier,
        p_source: "checkout", p_stripe_ref: cycleId, p_error: reason,
      });
      if (cErr) throw cErr;
      if (pkg && kid) {
        const { error: fErr } = await admin.rpc("record_book_result", {
          p_cycle_id: cycleId, p_child_id: childId, p_book_slug: pkg,
          p_child_name: kid.name as string, p_book_title: null,
          p_page_count: null, p_storage_path: null, p_sha256: null,
          p_status: "failed", p_failure_reason: reason,
        });
        if (fErr) console.error("record_book_result (book) failed", fErr);
      }
    };
    if (!kid) return await fail("validation: the purchased child is not on the buyer's profile");
    if (!pkg) return await fail("validation: no book package on the order");
    if (!kid.birth_date) {
      return await fail("validation: no birth_date on the child profile — birth Parsha cannot be computed");
    }
    const bp = birthParshaFor(kid.birth_date as string, !!kid.born_after_sunset);
    if (!bp) return await fail("validation: no regular birth Parsha found for the birth date");
    const payload: Record<string, unknown> = {
      order_id: cycleId,
      children: [{
        child_id: kid.id, child_name: kid.name,
        birthdate: kid.birth_date, lane: kid.lane,
        birth_parsha: bp, book_id: pkg,
      }],
    };
    const { error: queueErr } = await admin.rpc("queue_personalization_job", {
      p_cycle_id: cycleId, p_profile_id: profileId, p_tier: tier,
      p_source: "checkout", p_stripe_ref: cycleId,
      p_ship_name: null, p_ship_address: null, p_payload: payload,
      p_books: [{
        child_id: kid.id, child_name: kid.name, book_slug: pkg,
        storage_path: `personalization/${profileId}/${kid.id}/${cycleId}/${pkg}.pdf`,
      }],
    });
    if (queueErr) throw new Error(`queue write failed: ${queueErr.message}`);
  } catch (e) {
    await recordUnsavedOrder(cycleId, profileId, tier, "checkout", cycleId, e);
    throw e; // the book is paid for: 500, so Stripe retries
  }
}

// An order that could not be saved: leave a visible record if the
// database will take one. Never throws; the caller rethrows the cause.
async function recordUnsavedOrder(
  cycleId: string, profileId: string, tier: string | null,
  source: "checkout" | "renewal", stripeRef: string, cause: unknown,
): Promise<void> {
  console.error("personalization order not saved", cycleId, cause);
  try {
    const { error } = await admin.rpc("record_invocation_failure", {
      p_cycle_id: cycleId, p_profile_id: profileId, p_tier: tier,
      p_source: source, p_stripe_ref: stripeRef,
      p_error: (cause as { message?: string })?.message || String(cause),
    });
    if (error) console.error("record_invocation_failure failed", error);
  } catch (e2) {
    console.error("record_invocation_failure failed", e2);
  }
}

// F1 TIER GATE helper — the owner by role may queue a membership cycle
// even on the Member tier; everyone else needs tier 'plus'.
async function profileIsOwner(profileId: string): Promise<boolean> {
  const { data } = await admin.from("profiles").select("role")
    .eq("id", profileId).maybeSingle();
  return data?.role === "owner";
}

// recordGenerationJob — the whole queue branch. It runs LAST, after the
// membership work has landed. Children who cannot be made are recorded
// and answered 200; an order that could not be SAVED is recorded if
// possible, then thrown, so Stripe retries it. Idempotent:
// queue_personalization_job() returns the existing job for a cycle
// instead of queueing twice, so Stripe retries of the same event are
// no-ops. The webhook answers Stripe as soon as the row is written;
// the runner does the rest, whenever it next wakes.
async function recordGenerationJob(args: {
  cycleId: string; profileId: string; tier: string | null;
  source: "checkout" | "renewal"; stripeRef: string;
  shipName?: string | null; shipAddress?: unknown;
  shipTo?: Record<string, unknown> | null;
  box: BoxSelection;
}): Promise<void> {
  const { cycleId, profileId } = args;
  if (args.box.count === 0) {
    console.log("no paid boxes; no books queued", cycleId);
    return;
  }
  try {
    const { ready, failed } = await assembleGenChildren(profileId, cycleId, args.box);

    if (ready.length === 0) {
      console.error("personalization: no generatable children for cycle", cycleId);
      const { error: cErr } = await admin.rpc("record_invocation_failure", {
        p_cycle_id: cycleId, p_profile_id: profileId, p_tier: args.tier,
        p_source: args.source, p_stripe_ref: args.stripeRef,
        p_error: "no generatable children (every child failed validation or has no package for her lane)",
      });
      if (cErr) throw cErr;
      // Still record the per-child failures that carry a book slug,
      // so each one is a visible hold-with-notice, not a silent skip.
      // (A lane with no package has no slug and no book row can be
      // keyed for it; that failure lives on the cycle's last_error.)
      for (const f of failed) {
        if (!f.book_slug) continue;
        const { error: failErr } = await admin.rpc("record_book_result", {
          p_cycle_id: cycleId, p_child_id: f.child_id, p_book_slug: f.book_slug,
          p_child_name: f.child_name, p_book_title: null, p_page_count: null,
          p_storage_path: null, p_sha256: null, p_status: "failed",
          p_failure_reason: f.reason,
        });
        if (failErr) console.error("record_book_result (validation) failed", failErr);
      }
      return;
    }

    // The payload is the generator's family input shape, EXACTLY
    // (BUILD-NOTE): {order_id, children:[{child_id, child_name,
    // birthdate, lane, birth_parsha, book_id}]} — plus ship_to when
    // the order carried shipping details (the runner passes
    // --printer-manifest only then; the printer manifest stays
    // name/address-only by the generator's own shape).
    const payload: Record<string, unknown> = {
      order_id: cycleId,
      children: ready.map((c) => ({
        child_id: c.child_id,
        child_name: c.child_name,
        birthdate: c.birthdate,
        lane: c.lane,
        birth_parsha: c.birth_parsha,
        book_id: c.book_id,
      })),
    };
    if (args.shipTo) payload.ship_to = args.shipTo;

    const { error: queueErr } = await admin.rpc("queue_personalization_job", {
      p_cycle_id: cycleId, p_profile_id: profileId, p_tier: args.tier,
      p_source: args.source, p_stripe_ref: args.stripeRef,
      p_ship_name: args.shipName ?? null,
      p_ship_address: args.shipAddress ?? null,
      p_payload: payload,
      p_books: ready.map((c) => ({
        child_id: c.child_id, child_name: c.child_name,
        book_slug: c.book_id, storage_path: c.storage_path,
      })),
    });
    if (queueErr) throw new Error(`queue write failed: ${queueErr.message}`);

    // Children who could not be generated: recorded failed, by name.
    for (const f of failed) {
      if (!f.book_slug) continue;
      const { error: failErr } = await admin.rpc("record_book_result", {
        p_cycle_id: cycleId, p_child_id: f.child_id, p_book_slug: f.book_slug,
        p_child_name: f.child_name, p_book_title: null, p_page_count: null,
        p_storage_path: null, p_sha256: null, p_status: "failed",
        p_failure_reason: f.reason,
      });
      if (failErr) console.error("record_book_result (validation) failed", failErr);
    }
  } catch (e) {
    if (e instanceof BoxMismatch) {
      // Retrying cannot fix this, so record it and answer 200.
      console.error("personalization:", e.message, cycleId);
      const { error: cErr } = await admin.rpc("record_invocation_failure", {
        p_cycle_id: cycleId, p_profile_id: profileId, p_tier: args.tier,
        p_source: args.source, p_stripe_ref: args.stripeRef, p_error: e.message,
      });
      if (cErr) throw cErr;
      return;
    }
    await recordUnsavedOrder(cycleId, profileId, args.tier, args.source, args.stripeRef, e);
    throw e; // paid for: 500, so Stripe retries (every step is idempotent)
  }
}

async function profileIdByEmail(email: string): Promise<string | null> {
  let page = 1;
  for (;;) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    // A failed lookup is not "no account": throw, so Stripe retries.
    if (error || !data) throw error ?? new Error("listUsers returned no data");
    for (const u of data.users) {
      if ((u.email || "").toLowerCase() === email.toLowerCase()) return u.id;
    }
    if (data.users.length < 200) return null;
    page++;
  }
}

// ---- Membership identity (architect-reviewed, 2026-12-22) ----
// A subscription is a FAMILY MEMBERSHIP only if it carries the Member
// product, the Member Plus product, or the Three-Child Deal price.
// Sponsorships live on their own products and — like everything else —
// never create, change, or cancel a membership row.
const MEMBER_PRODUCT_ID = "prod_Vqb5jOiXS13uyw";
const PLUS_PRODUCT_ID = "prod_Vqb5V7F9YgZufv";
const DEAL_PRICE_ID = "price_1UpaC1KmpdjwBG8dN8Jze6k4"; // $100/mo deal (the $99 price was archived 2026-12-22)
// Prices that live on the Plus product but are house-only (no box rides
// them), so they never make a family Plus by themselves.
const PLUS_HOUSE_PRICE_IDS = new Set([
  "price_1UottSKmpdjwBG8dHsRMa9jd", // $10/mo on the Plus product
  "price_1UottZKmpdjwBG8dKnLxTdAd", // $100/yr on the Plus product
]);
function isMembershipSub(sub: Stripe.Subscription): boolean {
  return sub.items.data.some((it) =>
    it.price?.product === MEMBER_PRODUCT_ID ||
    it.price?.product === PLUS_PRODUCT_ID ||
    it.price?.id === DEAL_PRICE_ID
  );
}

// The endpoint's API version (2026-11-18) no longer carries
// invoice.subscription: a subscription invoice names its subscription
// under parent.subscription_details.subscription. Read both shapes.
// An invoice whose subscription cannot be resolved is logged and
// never mutates a membership — no customer/email fallback (lead
// advisor directive, 2026-12-22).
function invoiceSubscriptionId(inv: Stripe.Invoice): string | null {
  const o = inv as unknown as Record<string, unknown>;
  if (typeof o.subscription === "string" && o.subscription) {
    return o.subscription;
  }
  const parent = o.parent as
    | { subscription_details?: { subscription?: unknown } }
    | undefined;
  const sub = parent?.subscription_details?.subscription;
  return typeof sub === "string" && sub ? sub : null;
}

type MembershipRow = {
  profile_id: string; status: string; funded_by: string;
  stripe_subscription_id: string | null;
};

async function membershipBy(column: string, value: string): Promise<MembershipRow | null> {
  const { data, error } = await admin.from("memberships")
    .select("profile_id, status, funded_by, stripe_subscription_id").eq(column, value).maybeSingle();
  if (error) throw error; // unknown ownership is never treated as "no owner"
  return data as MembershipRow | null;
}

// May this checkout point the family's row at its subscription? Yes
// when there is no row or the row already names it. Otherwise only a
// live subscription may, and only if it is newer than the one the row
// names, so a replayed old checkout can never take the row back.
async function checkoutMayOwnRow(row: MembershipRow | null, sub: Stripe.Subscription): Promise<boolean> {
  if (!row || row.stripe_subscription_id === sub.id) return true;
  if (sub.status !== "active" && sub.status !== "trialing") return false;
  if (!row.stripe_subscription_id) return true;
  try {
    const current = await stripe.subscriptions.retrieve(row.stripe_subscription_id);
    return sub.created > current.created;
  } catch (e) {
    if ((e as { code?: string }).code === "resource_missing") return true;
    throw e;
  }
}

// onlyIfOwned: write only while the row still names this subscription
// (one atomic statement), used by every path except checkout.
async function writeMembership(
  profileId: string, sub: Stripe.Subscription, customerId: string, onlyIfOwned: boolean,
) {
  const status = sub.status === "active" || sub.status === "trialing" ? "active"
    : sub.status === "past_due" || sub.status === "unpaid" ? "past_due"
    : sub.status === "canceled" ? "canceled" : null;
  if (!status) return; // incomplete / paused: not a membership state
  // Which tier (Serg's emblem system): Plus is decided by WHAT was
  // bought, never by a dollar amount. A line item on the Member Plus
  // product means Plus — the $36 box price rides that product, and so
  // does the computed 4+-child stretch price — as does the $100
  // Three-Child Deal price itself; the house-only Plus-product prices
  // above never count. The $10 house alone means Member. (The old
  // amount match — exactly $36 or exactly $99 — broke twice: a
  // 4+-child family at $132+ fell through to Member, and a $36 sponsor
  // subscription could read as Plus.)
  const isPlus = sub.items.data.some((it) =>
    it.price?.id === DEAL_PRICE_ID ||
    (it.price?.product === PLUS_PRODUCT_ID &&
      !PLUS_HOUSE_PRICE_IDS.has(it.price?.id ?? ""))
  );
  const row = {
    profile_id: profileId,
    status,
    tier: isPlus ? "plus" : "member",
    // The family's own subscription now funds this row (a takeover ends
    // the gift's funding of it).
    funded_by: "self",
    gift_id: null,
    stripe_customer_id: customerId,
    stripe_subscription_id: sub.id,
    current_period_end: sub.current_period_end
      ? new Date(sub.current_period_end * 1000).toISOString() : null,
    updated_at: new Date().toISOString(),
  };
  const { error } = onlyIfOwned
    ? await admin.from("memberships").update(row).eq("stripe_subscription_id", sub.id)
      .neq("status", "canceled") // a canceled subscription never comes back
    : await admin.from("memberships").upsert(row, { onConflict: "profile_id" });
  if (error) throw error; // 500, so Stripe retries; never lose a paid change
}

// No row names this subscription. Only a live membership may take a row,
// and only when there is no row, when the membership on the row has
// ended, or when a gift is standing in for it (her own paid membership
// comes first; gift_sweep restores the gift if hers ends within the
// term). Anything else is untouched.
async function claimFreeRow(sub: Stripe.Subscription, custId: string): Promise<void> {
  const cust = await stripe.customers.retrieve(custId);
  const email = !cust.deleted ? (cust.email || "") : "";
  const pid = email ? await profileIdByEmail(email) : null;
  const row = pid ? await membershipBy("profile_id", pid) : null;
  const live = sub.status === "active" || sub.status === "trialing";
  const free = !row || row.status === "canceled" || row.status === "none" ||
    (row.funded_by === "gift" && !row.stripe_subscription_id);
  if (pid && live && free) {
    await writeMembership(pid, sub, custId, false);
  } else {
    console.log("subscription does not own a membership; untouched", sub.id);
  }
}

Deno.serve(async (req) => {
  const sig = req.headers.get("stripe-signature");
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      body, sig!, Deno.env.get("STRIPE_WEBHOOK_SECRET")!, undefined, cryptoProvider,
    );
  } catch (e) {
    console.error("signature check failed", e);
    return new Response("bad signature", { status: 400 });
  }
  try {
    if (event.type === "checkout.session.completed") {
      const s = event.data.object as Stripe.Checkout.Session;
      const kind = (s.metadata?.bolk_kind || "") as string;

      if (kind === "gift") {
        // ---- GIFT: a one-time payment. There is NO subscription to
        // retrieve — do not look for one. activate_gift() verifies the
        // amount against the gifts row, starts the term, and credits the
        // GIVER's meter. Idempotent: Stripe retries no-op.
        if (s.mode === "payment" && s.payment_status === "paid") {
          const { error } = await admin.rpc("activate_gift", {
            p_checkout_session_id: s.id,
            p_payment_intent_id: (s.payment_intent as string) || null,
            p_amount_cents: s.amount_total ?? -1,
          });
          // The gift is paid for: a failure must be retried, never lost.
          // activate_gift is idempotent, so a retry cannot credit twice.
          if (error) throw error;
          // (d) save the gift-box shipping address; a retry rewrites it.
          const giftShip = shippingFromSession(s);
          if (giftShip.address && s.metadata?.bolk_gift_id) {
            const { error: shipErr } = await admin.from("gift_ship_to").upsert({
              gift_id: s.metadata.bolk_gift_id,
              ship_name: giftShip.name, ship_address: giftShip.address,
              updated_at: new Date().toISOString(),
            }, { onConflict: "gift_id" });
            if (shipErr) throw shipErr;
          }
        } else {
          console.log("gift session completed but not paid", s.id, s.payment_status);
        }
      } else if (kind === "giftbox") {
        // ---- GIFTBOX: a one-time box set for another family's child
        // (Serg, 2026-12-28). Payment flips the gift to
        // awaiting_address; the receiving parent's claim page does the
        // rest. The invitation email rides Resend when its key is in
        // the function's secrets; until then the buyer's own status
        // list carries the claim link, and an email failure here must
        // never fail the payment record.
        if (s.mode === "payment" && s.payment_status === "paid" && s.metadata?.bolk_giftbox_id) {
          const gid = s.metadata.bolk_giftbox_id;
          const { data: g } = await admin.from("box_gifts")
            .select("id, status, parent_email, child_first, claim_token, buyer_profile")
            .eq("id", gid).maybeSingle();
          if (g && g.status === "pending_payment") {
            const { error } = await admin.from("box_gifts").update({
              status: "awaiting_address",
              stripe_payment_intent: (s.payment_intent as string) || null,
              paid_at: new Date().toISOString(),
            }).eq("id", gid);
            if (error) throw error;
            const resendKey = Deno.env.get("RESEND_API_KEY");
            if (resendKey) {
              try {
                const { data: bp } = await admin.from("profiles")
                  .select("display_name").eq("id", g.buyer_profile).maybeSingle();
                const dn = (bp?.display_name as string) || "";
                const fam = dn.includes(" ") ? dn.split(" ").slice(-1)[0] : dn;
                const link = `https://bookoflifekids.com/gift-claim.html?g=${g.claim_token}`;
                await fetch("https://api.resend.com/emails", {
                  method: "POST",
                  headers: { "Authorization": `Bearer ${resendKey}`, "Content-Type": "application/json" },
                  body: JSON.stringify({
                    from: "Book of Life Kids <hello@bookoflifekids.com>",
                    to: [g.parent_email],
                    subject: `A gift for ${g.child_first} 💛`,
                    html: `<p>Shalom!</p><p>The <strong>${fam || "A friend"} family</strong> has gifted your household a set of Book of Life Kids books for <strong>${g.child_first}</strong>. The books are already paid for — all we need is your address.</p><p>Please complete your address and tap confirm: that's your green light for us to ship them to your house.</p><p><a href="${link}">Give your address and confirm →</a></p><p>With love,<br>Book of Life Kids</p>`,
                  }),
                });
              } catch (e) {
                console.error("giftbox email failed (the buyer's link still works)", e);
              }
            }
          }
        } else {
          console.log("giftbox session completed but not paid", s.id, s.payment_status);
        }
      } else if (kind === "book") {
        // ---- ONE-TIME PERSONALIZED BOOK ($15): a single payment, NO
        // subscription, NO membership change. Queue the generation
        // job for the one child + package on the order. If the order
        // cannot be saved it throws, so Stripe retries.
        if (s.mode === "payment" && s.payment_status === "paid") {
          await recordBookJob(s);
        } else {
          console.log("book session completed but not paid", s.id, s.payment_status);
        }
      } else if (s.mode === "subscription" && s.subscription) {
        // ---- FAMILY + TAKEOVER + legacy Payment Links (v2 behavior) ----
        const sub = await stripe.subscriptions.retrieve(s.subscription as string);
        const email = s.customer_details?.email || s.customer_email || "";
        const pid = email ? await profileIdByEmail(email) : null;
        if (!isMembershipSub(sub)) {
          // A sponsorship (or any non-membership subscription) bought
          // with an account's email is NOT a membership: no membership
          // write, no referral credit, no book job.
          console.log("checkout completed; not a membership subscription, skipped", sub.id);
        } else if (pid && !(await checkoutMayOwnRow(await membershipBy("profile_id", pid), sub))) {
          console.log("checkout for an older or ended subscription; membership untouched", sub.id);
        } else if (pid) {
          await writeMembership(pid, sub, (s.customer as string) || (sub.customer as string), false);
          // Referral conversion: if this profile arrived by referral, this
          // may be the moment it became a paying member. The RPC checks
          // funded_by='self' + active itself and credits the referrer once.
          // A takeover on trial has paid nothing yet: the invoice.paid
          // branch credits it when her first charge goes through.
          if (sub.status === "active") {
            const { error: refErr } = await admin.rpc(
              "credit_referral_if_pending", { p_profile: pid });
            if (refErr) throw refErr;
          }
          if (kind === "takeover" && s.metadata?.bolk_gift_id) {
            // The receiver continued her gift herself: her row now points
            // at HER subscription (upsert above). Close the gift's loop.
            const { error: toErr } = await admin.rpc("finalize_takeover", {
              p_gift: s.metadata.bolk_gift_id,
              p_subscription_id: sub.id,
            });
            if (toErr) throw toErr;
          }
          // ---- v4: a paid FAMILY order queues personalization ----
          // generation for the family's children. Gift sessions never
          // reach here (the gift arm above is mode 'payment'); this
          // branch is family / takeover / legacy subscription sessions.
          // recordGenerationJob runs last: if the order cannot be saved
          // it throws, and Stripe retries the whole event safely. The
          // cycle id is the session's invoice when there is one (the
          // same id the renewal branch keys on), else the session id.
          const { data: memRow } = await admin.from("memberships")
            .select("tier").eq("profile_id", pid).maybeSingle();
          // Shipping from the session; a takeover falls back to the gift's
          // saved gift-box address (d) when the session carries none.
          let ship = shippingFromSession(s);
          if (kind === "takeover" && !ship.address && s.metadata?.bolk_gift_id) {
            ship = await savedShipping("gift_ship_to", "gift_id", s.metadata.bolk_gift_id);
          }
          // (e) keep the address so every renewal carries it.
          await saveMembershipShipping(pid, ship);
          // F1 TIER GATE: a $10 Member cycle never queues full books.
          // Member Plus, or the owner by role, does. (The database
          // enforces the same rule; this skip keeps the log honest.)
          if (((memRow?.tier as string) || null) !== "plus" && !(await profileIsOwner(pid))) {
            console.log("personalization: membership tier is not Plus; full-book generation not queued", pid, (memRow?.tier as string) || null);
          } else await recordGenerationJob({
            cycleId: typeof s.invoice === "string" ? s.invoice : s.id,
            profileId: pid,
            tier: (memRow?.tier as string) || null,
            source: "checkout",
            stripeRef: s.id,
            shipName: ship.name,
            shipAddress: ship.address,
            shipTo: ship.shipTo,
            box: boxSelection(sub),
          });
        } else {
          console.log("checkout completed; no site account for email", email);
        }
      }
    } else if (event.type === "customer.subscription.deleted") {
      // (b) A canceled family keeps access to the end of the period it
      // paid for. Read the subscription as it is NOW through the pinned
      // client (the event's API version has no subscription-level
      // current_period_end).
      const sub = await stripe.subscriptions.retrieve(
        (event.data.object as Stripe.Subscription).id, { expand: ["latest_invoice"] });
      // Stripe moves the period forward even when the renewal payment
      // fails. If this period's own invoice was never paid, access ended
      // when the period began.
      const last = sub.latest_invoice as Stripe.Invoice | null;
      const unpaid = !!last && last.status !== "paid" &&
        (last.billing_reason === "subscription_cycle" ||
          last.billing_reason === "subscription_create");
      const end = unpaid ? sub.current_period_start : sub.current_period_end;
      const endISO = end ? new Date(end * 1000).toISOString() : null;
      const patch: Record<string, unknown> = {
        status: "canceled", updated_at: new Date().toISOString(),
      };
      if (endISO) patch.current_period_end = endISO;
      // One atomic statement: only the row that names this subscription.
      const { error } = await admin.from("memberships")
        .update(patch)
        .eq("stripe_subscription_id", sub.id);
      if (error) throw error;
    } else if (event.type === "customer.subscription.updated") {
      // Events can arrive late or out of order, and the endpoint's API
      // version has no subscription-level current_period_end. Read the
      // subscription as it is NOW, through the pinned client.
      const sub = await stripe.subscriptions.retrieve(
        (event.data.object as Stripe.Subscription).id);
      const custId = sub.customer as string;
      if (!isMembershipSub(sub)) {
        console.log("subscription.updated for a non-membership subscription; skipped", sub.id);
        return new Response(JSON.stringify({ received: true }),
          { status: 200, headers: { "Content-Type": "application/json" } });
      }
      const owned = await membershipBy("stripe_subscription_id", sub.id);
      if (owned) {
        await writeMembership(owned.profile_id, sub, custId, true);
      } else {
        await claimFreeRow(sub, custId);
      }
    } else if (event.type === "invoice.payment_failed") {
      const inv = event.data.object as Stripe.Invoice;
      // Match the family's MEMBERSHIP subscription exactly — a failed
      // sponsorship payment must never mark the family's membership
      // past due, and an invoice whose subscription cannot be
      // resolved mutates nothing.
      const failedSubId = invoiceSubscriptionId(inv);
      if (!failedSubId) {
        console.log("invoice.payment_failed without a resolvable subscription; membership untouched", inv.id);
      } else {
        // A late failure notice must not undo a payment that has since
        // gone through, so act only if Stripe says it is still past due.
        const sub = await stripe.subscriptions.retrieve(failedSubId);
        if (sub.status === "past_due" || sub.status === "unpaid") {
          const { error } = await admin.from("memberships")
            .update({ status: "past_due", updated_at: new Date().toISOString() })
            .eq("stripe_subscription_id", failedSubId).eq("status", "active");
          if (error) throw error;
        }
      }
    } else if (event.type === "invoice.paid") {
      // ---- v4: a paid RENEWAL invoice is a new personalization ----
      // cycle. billing_reason 'subscription_cycle' ONLY:
      // 'subscription_create' is the first invoice of a checkout (the
      // checkout branch queues that cycle — keying both on the same
      // invoice id would make this a no-op anyway), and manual /
      // one-off invoices are not cycles. NOTE: the Stripe endpoint
      // must be subscribed to invoice.paid for this branch to ever
      // fire — that is a deploy step (RUNBOOK.md), not code.
      const inv = event.data.object as Stripe.Invoice;
      const cycleSubId = invoiceSubscriptionId(inv);
      if (inv.billing_reason === "subscription_cycle" && cycleSubId) {
        // Read the subscription as it is NOW: its metadata carries the
        // order's paid box selection (bolk_box_child_ids / bolk_child_count).
        const sub = await stripe.subscriptions.retrieve(cycleSubId);
        // The paid invoice can arrive before subscription.updated: settle
        // who owns the row first, so a paid renewal never loses its books.
        if (!(await membershipBy("stripe_subscription_id", cycleSubId))) {
          if (isMembershipSub(sub)) await claimFreeRow(sub, sub.customer as string);
        }
        const { data: mem, error: memErr } = await admin.from("memberships")
          .select("profile_id, tier")
          .eq("stripe_subscription_id", cycleSubId)
          .maybeSingle();
        if (memErr) throw memErr;
        if (mem?.profile_id) {
          if (inv.amount_paid > 0) {
            // The first real charge after a takeover trial lands here.
            // The RPC credits a referral at most once.
            const { error: refErr } = await admin.rpc(
              "credit_referral_if_pending", { p_profile: mem.profile_id });
            if (refErr) throw refErr;
          }
          // (e) carry the address saved at checkout into this renewal.
          // Fallbacks: the last cycle with a saved address (old rows), then
          // the gift's saved gift-box address for a takeover subscription.
          const pid = mem.profile_id as string;
          let ship = await savedShipping("membership_ship_to", "profile_id", pid);
          if (!ship.address) {
            const { data: prev, error: prevErr } = await admin
              .from("personalization_cycles")
              .select("ship_name, ship_address")
              .eq("profile_id", pid)
              .not("ship_address->>line1", "is", null)
              .order("created_at", { ascending: false })
              .limit(1).maybeSingle();
            if (prevErr) throw prevErr;
            if (prev?.ship_address) {
              const name = (prev.ship_name as string) || null;
              const address = prev.ship_address as Record<string, unknown>;
              ship = { name, address, shipTo: shipToFromSaved(name, address) };
            } else if (sub.metadata?.bolk_kind === "takeover" && sub.metadata?.bolk_gift_id) {
              ship = await savedShipping("gift_ship_to", "gift_id", sub.metadata.bolk_gift_id);
            }
            await saveMembershipShipping(pid, ship);
          }
          // F1 TIER GATE: same rule on renewal — a $10 Member cycle
          // never queues full books; Plus or the owner by role does.
          if (((mem.tier as string) || null) !== "plus" && !(await profileIsOwner(pid))) {
            console.log("personalization: renewal tier is not Plus; full-book generation not queued", pid, (mem.tier as string) || null);
          } else await recordGenerationJob({
            cycleId: inv.id,
            profileId: pid,
            tier: (mem.tier as string) || null,
            source: "renewal",
            stripeRef: inv.id,
            shipName: ship.name,
            shipAddress: ship.address,
            shipTo: ship.shipTo,
            box: boxSelection(sub),
          });
        } else {
          console.log("invoice.paid cycle; no membership for subscription", cycleSubId);
        }
      }
    } else if (event.type === "checkout.session.expired") {
      const s = event.data.object as Stripe.Checkout.Session;
      if (s.metadata?.bolk_kind === "gift") {
        const { error } = await admin.rpc("expire_gift_checkout", {
          p_checkout_session_id: s.id,
        });
        if (error) console.error("expire_gift_checkout failed", error);
      }
    }
  } catch (e) {
    console.error("handler error", e);
    return new Response("handler error", { status: 500 });
  }
  return new Response(JSON.stringify({ received: true }),
    { status: 200, headers: { "Content-Type": "application/json" } });
});
