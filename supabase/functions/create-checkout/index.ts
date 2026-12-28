// create-checkout — the calculator IS the buy path. LIVE since
// 2026-12-21; hardened 2026-12-22 (F5): instant-only payment methods
// with the Afterpay subscription carve-out, server-derived child count,
// duplicate-membership block, shipping collection on box sessions, the
// book lane + birth-date guard, and the 2027-01-21 price switches.
// One authenticated endpoint behind every membership
// purchase button on the site:
//
//   mode 'family'   -> a Stripe SUBSCRIPTION Checkout Session for the
//                      caller's own family, priced by the calculator
//                      rules recomputed HERE (never a client total).
//                      A caller who ALREADY holds a live self-funded
//                      subscription never gets a second one: her plan
//                      is CHANGED in place (items swapped on the same
//                      subscription, proration invoiced immediately —
//                      the difference is charged or credited, nothing
//                      more), and the answer carries the old total,
//                      the new total, and what was due today.
//   mode 'plan'     -> read-only: the caller's current plan as Stripe
//                      holds it (has_plan, monthly total, box children),
//                      so the calculator can show "your plan today" and
//                      pre-check the right boxes.
//   OWNER: a caller whose profile role is 'owner' walks every flow
//                      end-to-end and is NEVER charged: no Checkout
//                      Session is created and no subscription is
//                      touched; the answer is the simulated result the
//                      page renders as its confirmation (Serg's order,
//                      2026-12-28 — the owner tests with his own $10
//                      subscription and must never be billed twice).
//   mode 'gift'     -> a one-time PAYMENT Checkout Session for exactly
//                      the chosen term. Billing-Integrity Law: NO
//                      subscription object is created on the giver,
//                      no renewal exists, the term end is hard. A
//                      public.gifts row is written first
//                      (status 'pending_payment'); the webhook's
//                      activate_gift() funds it when paid. Gifts are
//                      membership/digital only: no box children are
//                      sold, and a request carrying boxes is refused.
//   mode 'takeover' -> the gift RECEIVER's own subscription session
//                      ("Continue it myself"): her card, her click,
//                      subscription_data.trial_end = the gift's
//                      ends_at so her first charge lands when the gift
//                      term ends (Stripe needs 48 hours' notice, so in
//                      the last two days it lands up to 2 days later).
//
// Auth: the caller's Supabase JWT (Authorization: Bearer <jwt>), and the
// caller's email must be VERIFIED — the same gate the database enforces
// with current_user_verified(). Deploy with JWT verification ON (the
// opposite of stripe-webhook, which Stripe calls).
//
// Secrets: STRIPE_SECRET_KEY (shared with stripe-webhook).
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are
// provided by the platform. The gifts-row insert uses service_role
// because gifts deliberately has no client write policy.
//
// PRICING (Serg's rulings — recomputed server-side, in cents):
//   monthly(n) for n box children:
//     n = 0  -> 1000            (Rising Star — the $10 house alone)
//     n = 1  -> 1000 + 3600     = 4600
//     n = 2  -> 1000 + 7200     = 8200
//     n = 3  -> 10000 flat      (Three-Child Deal; the $10 line is GONE)
//     n >= 4 -> 10000 + 3300 * (n - 3)  (the deal STRETCHES at $33)
//   tier: n = 0 -> 'member', n >= 1 -> 'plus'.
//   Gifts: term buttons 1/2/3/6 months prepaid once at monthly(n);
//   the FULL YEAR button charges 10 * monthly(n) for a 12-month term.
//   Dated switch (2027-01-21, midnight New York, new checkouts only — running
//   subscriptions are untouched): Member monthly $10 -> $15, Member
//   yearly $100 -> $150, single book $15 -> $19.99.
import Stripe from "npm:stripe@17";
import { createClient } from "npm:@supabase/supabase-js@2";

const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  apiVersion: "2024-06-20",
  httpClient: Stripe.createFetchHttpClient(),
});
const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);
const anon = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_ANON_KEY")!,
);

// --- Stripe catalog anchors (verify in RUNBOOK.md §3 before deploy) ---
const PLUS_PRODUCT_ID = "prod_Vqb5V7F9YgZufv";             // Member Plus
const DEAL_PRICE_ID = "price_1UpaC1KmpdjwBG8dN8Jze6k4";   // $100/mo deal
const SITE = "https://bookoflifekids.com";

// Three dated price switches ride ONE date, 2027-01-21 (New York): new
// checkouts use the new catalog; running subscriptions keep their
// existing Stripe price. The yearly Member price also governs the
// 12-month gift term (10 x monthly(n)).
const PRICE_SWITCH_AT = Date.UTC(2027, 0, 21, 5, 0, 0); // midnight in New York
const MEMBER_PRICE_ID_BEFORE = "price_1UottRKmpdjwBG8daRjJw8ct"; // $10/mo Member
const MEMBER_PRICE_ID_AFTER = "price_1UpbXXKmpdjwBG8dV2TSyyfH"; // $15/mo Member
const MEMBER_YEARLY_PRICE_ID_BEFORE = "price_1UottSKmpdjwBG8deMl3T88y"; // $100/yr Member
const MEMBER_YEARLY_PRICE_ID_AFTER = "price_1UpbZYKmpdjwBG8drVAN3UXG"; // $150/yr Member
const BOOK_PRICE_ID_BEFORE = "price_1UpaG3KmpdjwBG8dZi3JOg1n"; // $15 one-time book
const BOOK_PRICE_ID_AFTER = "price_1UpaQsKmpdjwBG8d8GDTQLkj"; // $19.99 one-time book
const MEMBER_CENTS_BEFORE = 1000;
const MEMBER_CENTS_AFTER = 1500;
const BOOK_CENTS_BEFORE = 1500;
const BOOK_CENTS_AFTER = 1999;

function afterPriceSwitch(now = Date.now()): boolean {
  return now >= PRICE_SWITCH_AT;
}
function memberPriceId(): string {
  return afterPriceSwitch() ? MEMBER_PRICE_ID_AFTER : MEMBER_PRICE_ID_BEFORE;
}
function memberYearlyPriceId(): string {
  return afterPriceSwitch() ? MEMBER_YEARLY_PRICE_ID_AFTER : MEMBER_YEARLY_PRICE_ID_BEFORE;
}
function memberCents(): number {
  return afterPriceSwitch() ? MEMBER_CENTS_AFTER : MEMBER_CENTS_BEFORE;
}
function bookPriceId(): string {
  return afterPriceSwitch() ? BOOK_PRICE_ID_AFTER : BOOK_PRICE_ID_BEFORE;
}
function bookCents(): number {
  return afterPriceSwitch() ? BOOK_CENTS_AFTER : BOOK_CENTS_BEFORE;
}

// The single-book packages the generator can actually make today
// (its registered books.json set). A package outside this list is
// refused here, so a paid order can never name an unmakeable book.
// Each package belongs to one lane; a book can only be bought for a
// child in that lane.
const BOOK_PACKAGES: Record<string, { title: string; lane: string }> = {
  "vayechi-5-12": { title: "Parshas Vayechi", lane: "5-12" },
  "vayigash-5-12": { title: "Parshas Vayigash", lane: "5-12" },
};

const BOX_CENTS = 3600;
const BOX_GIFT_CENTS = 4500; // the one-time Monthly Box price ($45)
const BOX_GIFT_PRICE_ID = "price_1UottRKmpdjwBG8d6FPLanJO"; // $45 one-time, Monthly Box product
const DEAL_CENTS = 10000;
const STRETCH_CENTS = 3300;
const MAX_CHILDREN = 12;

function monthlyCents(n: number): number {
  if (n <= 0) return memberCents();
  if (n === 1) return memberCents() + BOX_CENTS;
  if (n === 2) return memberCents() + 2 * BOX_CENTS;
  if (n === 3) return DEAL_CENTS;
  return DEAL_CENTS + STRETCH_CENTS * (n - 3);
}
function tierFor(n: number): "member" | "plus" {
  return n >= 1 ? "plus" : "member";
}

// The itemized receipt, BY NAME — the same lines the page shows. At the
// third child the membership line disappears and the deal line replaces
// it (Serg's ruling); the total here is the total that gets charged.
type Line = { label: string; cents: number };
function receiptLines(n: number, names: string[]): Line[] {
  if (n <= 0) return [{ label: "Family membership", cents: memberCents() }];
  if (n <= 2) {
    const lines: Line[] = [{ label: "Family membership", cents: memberCents() }];
    for (let i = 0; i < n; i++) {
      lines.push({ label: `${names[i] || "Child"}'s box`, cents: BOX_CENTS });
    }
    return lines;
  }
  const lines: Line[] = [{ label: "Three-Child Deal — the whole family", cents: DEAL_CENTS }];
  for (let i = 3; i < n; i++) {
    lines.push({ label: `${names[i] || "Child"}'s box (deal rate)`, cents: STRETCH_CENTS });
  }
  return lines;
}

// The $36/mo box price id is resolved from the Plus product (matched by
// amount + monthly recurrence) and cached, so a re-created price in
// Stripe never silently breaks checkout.
let boxPriceIdCache: string | null = null;
async function boxPriceId(): Promise<string> {
  if (boxPriceIdCache) return boxPriceIdCache;
  const prices = await stripe.prices.list({
    product: PLUS_PRODUCT_ID, active: true, limit: 100,
  });
  const hit = prices.data.find((p) =>
    p.unit_amount === BOX_CENTS && p.recurring?.interval === "month");
  if (!hit) throw new Error("box price ($36/mo) not found on the Plus product");
  boxPriceIdCache = hit.id;
  return hit.id;
}

// Subscription line items for a family/takeover plan of n box children.
// 0–2 ride the existing catalog prices; exactly 3 rides the deal price;
// 4+ is a computed price_data on the Plus product (no catalog price
// exists for the stretch, by design — the deal stretches dynamically).
async function subscriptionLineItems(n: number): Promise<Stripe.Checkout.SessionCreateParams.LineItem[]> {
  if (n <= 0) return [{ price: memberPriceId(), quantity: 1 }];
  if (n <= 2) {
    return [
      { price: memberPriceId(), quantity: 1 },
      { price: await boxPriceId(), quantity: n },
    ];
  }
  if (n === 3) return [{ price: DEAL_PRICE_ID, quantity: 1 }];
  return [{
    price_data: {
      currency: "usd",
      product: PLUS_PRODUCT_ID,
      unit_amount: monthlyCents(n),
      recurring: { interval: "month" },
    },
    quantity: 1,
  }];
}

// The site calls this function from the browser, on another origin, so the
// browser first sends an OPTIONS check and then needs these headers on
// every answer. Access is still decided by the caller's token below.
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

// Instant-only payment methods. Afterpay/Clearpay does not support
// subscriptions, so FAMILY and TAKEOVER sessions exclude it; GIFT and
// BOOK are one-time payments and may carry all six.
const SUBSCRIPTION_PAYMENT_METHODS: Stripe.Checkout.SessionCreateParams.PaymentMethodType[] = [
  "card", "link", "cashapp", "klarna", "amazon_pay",
];
const ONE_TIME_PAYMENT_METHODS: Stripe.Checkout.SessionCreateParams.PaymentMethodType[] = [
  "card", "link", "cashapp", "klarna", "amazon_pay", "afterpay_clearpay",
];

// Physical Member Plus boxes need a ship-to; Rising Star (n = 0) does not.
const SHIP_COUNTRIES = ["US", "CA"] as const;
function shippingParams(n: number): Pick<
  Stripe.Checkout.SessionCreateParams,
  "shipping_address_collection"
> {
  if (n < 1) return {};
  return {
    shipping_address_collection: {
      allowed_countries: [...SHIP_COUNTRIES],
    },
  };
}

type MembershipGuardRow = {
  status: string;
  funded_by: string;
  stripe_subscription_id: string | null;
  stripe_customer_id: string | null;
  current_period_end: string | null;
};

// Same expiry rule as record_listen() / spend_tokens() in rls-policies.sql:
// status = 'active' with a stale current_period_end is not a live membership.
function membershipIsLive(row: MembershipGuardRow | null): boolean {
  if (!row) return false;
  if (row.status === "past_due") return true;
  if (row.status !== "active") return false;
  if (!row.current_period_end) return true;
  return new Date(row.current_period_end) > new Date();
}

const LIVE_STRIPE_SUB_STATUSES = new Set([
  "active", "trialing", "past_due", "unpaid",
]);

async function stripeSubStillBilling(subId: string): Promise<Stripe.Subscription | null> {
  try {
    const sub = await stripe.subscriptions.retrieve(subId);
    return LIVE_STRIPE_SUB_STATUSES.has(sub.status) ? sub : null;
  } catch (e) {
    if ((e as { code?: string }).code === "resource_missing") return null;
    throw e;
  }
}

// A gift/sponsor-covered family starting a family checkout is told what
// covers them. A SELF-funded family is never blocked here any more: her
// plan is changed in place by changeFamilyPlan() below (Serg's order,
// 2026-12-28 — the old "write to hello@" dead-end is deleted; a member
// changes her plan in the flow, on her existing subscription).
async function blockCoveredFamilyCheckout(profileId: string): Promise<Response | null> {
  const { data, error } = await admin.from("memberships")
    .select("status, funded_by, stripe_subscription_id, stripe_customer_id, current_period_end")
    .eq("profile_id", profileId)
    .maybeSingle();
  if (error) {
    console.error("membership lookup failed", error);
    return json({ error: "could not verify membership" }, 500);
  }
  const mem = data as MembershipGuardRow | null;
  if (!membershipIsLive(mem)) return null;
  if (mem!.funded_by === "gift") {
    return json({
      error: "your membership is covered by a gift — use Continue it myself on that gift, or wait until it ends",
      code: "gift_active",
    }, 409);
  }
  if (mem!.funded_by === "sponsor_pool") {
    return json({
      error: "your membership is covered by sponsorship — no separate checkout is needed",
      code: "sponsored_active",
    }, 409);
  }
  if (mem!.funded_by === "self" && !mem!.stripe_subscription_id) {
    // Rare inconsistent row; still block to avoid parallel paid paths.
    return json({
      error: "you already have an active membership — contact support before starting another checkout",
      code: "already_subscribed",
    }, 409);
  }
  return null;
}

async function callerRole(profileId: string): Promise<string | null> {
  const { data, error } = await admin.from("profiles")
    .select("role").eq("id", profileId).maybeSingle();
  if (error) { console.error("profile lookup failed", error); return null; }
  return (data?.role as string) || null;
}

// The caller's own billing subscription, when Stripe says it is still
// billing. Stripe decides — the row's own dates can be stale.
async function liveSelfSubscription(profileId: string): Promise<Stripe.Subscription | null> {
  const { data, error } = await admin.from("memberships")
    .select("stripe_subscription_id, funded_by")
    .eq("profile_id", profileId)
    .maybeSingle();
  if (error || !data?.stripe_subscription_id) return null;
  if (data.funded_by !== "self") return null;
  return stripeSubStillBilling(data.stripe_subscription_id as string);
}

// What a subscription currently IS, in the calculator's own terms: the
// box count read from its lines (the webhook's boxSelection rules), the
// children named in its metadata, and the true monthly total summed
// from its items.
// Two membership-priced prices live on the Plus product (the webhook's
// house-price set); they are never box lines.
const PLUS_HOUSE_PRICE_IDS = new Set([
  "price_1UottSKmpdjwBG8dHsRMa9jd", // $10/mo on the Plus product
  "price_1UottZKmpdjwBG8dKnLxTdAd", // $100/yr on the Plus product
]);

function subSelection(sub: Stripe.Subscription): { count: number; childIds: string[]; monthlyCents: number } {
  let count = 0;
  let monthlyCents = 0;
  for (const it of sub.items.data) {
    const id = it.price?.id ?? "";
    const cents = it.price?.unit_amount ?? 0;
    const qty = it.quantity ?? 1;
    monthlyCents += cents * qty;
    if (id === DEAL_PRICE_ID) count += 3;
    else if (it.price?.product !== PLUS_PRODUCT_ID || PLUS_HOUSE_PRICE_IDS.has(id)) continue;
    else if (it.price?.recurring?.interval !== "year" && cents >= 9900) {
      count += 3 + Math.max(0, Math.round((cents - 10000) / 3300));
    } else count += qty;
  }
  const childIds = (sub.metadata?.bolk_box_child_ids || "")
    .split(",").map((x) => x.trim()).filter(Boolean);
  return { count, childIds, monthlyCents };
}

async function namesForChildIds(profileId: string, ids: string[]): Promise<string[]> {
  if (!ids.length) return [];
  const { data } = await admin.from("children")
    .select("id, name").eq("parent_id", profileId);
  const byId = new Map((data || []).map((k) => [k.id as string, k.name as string]));
  return ids.map((id) => byId.get(id) || "").filter(Boolean);
}

// PLAN CHANGE (Serg, 2026-12-28): swap the items on the member's
// EXISTING subscription — never a second subscription. Proration is
// invoiced immediately (always_invoice): an upgrade charges only the
// difference for the rest of the period; a downgrade credits it. If
// the difference cannot be collected, the swap is reverted untouched
// (proration_behavior 'none') and the member is told plainly.
async function changeFamilyPlan(
  sub: Stripe.Subscription,
  n: number,
  names: string[],
  boxChildIds: string[],
  profileId: string,
): Promise<Response> {
  // The calculator is monthly. A yearly plan changes at its renewal,
  // never silently mid-cycle into a different cadence.
  if (sub.items.data.some((it) => it.price?.recurring?.interval === "year")) {
    return json({
      error: "Your membership is on the yearly plan, so it changes when it renews rather than mid-cycle — nothing was charged.",
      code: "yearly_plan",
    }, 409);
  }
  const meta = {
    bolk_kind: "family",
    bolk_profile_id: profileId,
    bolk_tier: tierFor(n),
    bolk_child_count: String(n),
    bolk_box_child_ids: boxChildIds.join(","), // always set: Stripe merges metadata, so an omitted key would leave the old children on the plan
  };
  const target = await subscriptionLineItems(n);
  const items: Stripe.SubscriptionUpdateParams.Item[] = [
    ...sub.items.data.map((it) => ({ id: it.id, deleted: true })),
    ...target.map((t) => {
      const item: Stripe.SubscriptionUpdateParams.Item = { quantity: t.quantity ?? 1 };
      if (t.price) item.price = t.price as string;
      if (t.price_data) item.price_data = t.price_data as Stripe.SubscriptionUpdateParams.Item.PriceData;
      return item;
    }),
  ];
  const updated = await stripe.subscriptions.update(sub.id, {
    items,
    proration_behavior: "always_invoice",
    metadata: meta,
    expand: ["latest_invoice"],
  });
  const inv = updated.latest_invoice as Stripe.Invoice | null;
  let dueNow = 0;
  let credit = 0;
  if (inv) {
    if (typeof inv.total === "number" && inv.total < 0) credit = -inv.total;
    if (inv.amount_due > 0 && inv.status !== "paid") {
      let paidInv: Stripe.Invoice | null = null;
      try { paidInv = await stripe.invoices.pay(inv.id); } catch { paidInv = null; }
      if (!paidInv || paidInv.status !== "paid") {
        // Revert the swap exactly: original items back by price id,
        // no proration either way, original metadata restored.
        await stripe.subscriptions.update(sub.id, {
          items: [
            ...updated.items.data.map((it) => ({ id: it.id, deleted: true })),
            ...sub.items.data.map((it) => ({ price: it.price.id, quantity: it.quantity ?? 1 })),
          ],
          proration_behavior: "none",
          metadata: sub.metadata || {},
        });
        return json({
          error: `Your saved card was declined for the ${"$" + (inv.amount_due / 100).toFixed(2)} difference, so your plan was not changed. Update the card on your membership, then try again.`,
          code: "proration_declined",
        }, 402);
      }
      dueNow = paidInv.amount_paid;
    } else if (inv.status === "paid") {
      dueNow = inv.amount_paid;
    }
  }
  return json({
    plan_changed: true,
    changed: true,
    old_monthly_cents: subSelection(sub).monthlyCents,
    new_monthly_cents: monthlyCents(n),
    due_now_cents: dueNow,
    credit_cents: credit,
    monthly_cents: monthlyCents(n),
    tier: tierFor(n),
    lines: receiptLines(n, names),
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);

  // --- who is calling (JWT + verified email, the database's own gate) --
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "sign-in required" }, 401);
  const { data: userData, error: userErr } = await anon.auth.getUser(token);
  if (userErr || !userData?.user) return json({ error: "sign-in required" }, 401);
  const user = userData.user;
  if (!user.email_confirmed_at) {
    return json({ error: "verify your email first" }, 403);
  }
  const profileId = user.id;
  const email = user.email || "";

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }
  const mode = body.mode as string;

  try {
    // ================================================================
    // PLAN — read-only: the caller's current plan, as Stripe holds it
    // ================================================================
    if (mode === "plan") {
      const role = await callerRole(profileId);
      const sub = await liveSelfSubscription(profileId);
      if (!sub) return json({ has_plan: false, owner: role === "owner" });
      const sel = subSelection(sub);
      const planNames = await namesForChildIds(profileId, sel.childIds);
      return json({
        has_plan: true,
        owner: role === "owner",
        monthly_cents: sel.monthlyCents,
        child_count: sel.count,
        box_child_names: planNames,
        tier: tierFor(sel.count),
        lines: receiptLines(sel.count, planNames),
      });
    }

    // ================================================================
    // FAMILY — her own subscription (new, changed in place, or the
    // owner's charge-free test walk)
    // ================================================================
    if (mode === "family") {
      const n = Number(body.child_count);
      const names = Array.isArray(body.box_child_names)
        ? (body.box_child_names as unknown[]).map(String).slice(0, MAX_CHILDREN) : [];
      if (!Number.isInteger(n) || n < 0 || n > MAX_CHILDREN) {
        return json({ error: "child_count out of range" }, 400);
      }
      if (names.length !== n) {
        return json({ error: "box_child_names must name every box child" }, 400);
      }
      // A box is optional per child, so n may be anything from 0 to all of
      // them. Every box must name a different real child of this account.
      const { data: kids, error: kidsErr } = await admin.from("children")
        .select("id, name")
        .eq("parent_id", profileId).eq("is_parent", false)
        .is("removed_at", null);
      if (kidsErr || !kids) {
        console.error("children lookup failed", kidsErr);
        return json({ error: "could not verify your children" }, 500);
      }
      const unused = [...kids] as { id: string; name: string }[];
      const boxChildIds: string[] = [];
      for (const name of names) {
        const at = unused.findIndex((k) => k.name === name);
        if (at < 0) {
          return json({ error: "Add each child who gets a box to your account first, then choose them here." }, 400);
        }
        boxChildIds.push(unused.splice(at, 1)[0].id);
      }
      const role = await callerRole(profileId);
      const liveSub = await liveSelfSubscription(profileId);
      // OWNER: the full flow, simulated — no Stripe object is created
      // or touched, and nothing can ever be charged to the owner.
      if (role === "owner") {
        return json({
          owner_test: true,
          plan_changed: !!liveSub,
          changed: true,
          old_monthly_cents: liveSub ? subSelection(liveSub).monthlyCents : 0,
          new_monthly_cents: monthlyCents(n),
          due_now_cents: 0,
          credit_cents: 0,
          monthly_cents: monthlyCents(n),
          tier: tierFor(n),
          lines: receiptLines(n, names),
        });
      }
      // MEMBER: change the plan she already pays for, in place.
      if (liveSub) {
        const sel = subSelection(liveSub);
        const sameIds = sel.childIds.length === boxChildIds.length &&
          sel.childIds.every((id) => boxChildIds.includes(id));
        if (sel.count === n && sameIds) {
          return json({
            plan_changed: true,
            changed: false,
            old_monthly_cents: sel.monthlyCents,
            new_monthly_cents: sel.monthlyCents,
            due_now_cents: 0,
            credit_cents: 0,
            monthly_cents: sel.monthlyCents,
            tier: tierFor(n),
            lines: receiptLines(n, names),
          });
        }
        return await changeFamilyPlan(liveSub, n, names, boxChildIds, profileId);
      }
      // Gift/sponsor coverage is not hers to re-plan here.
      const blocked = await blockCoveredFamilyCheckout(profileId);
      if (blocked) return blocked;
      const monthly = monthlyCents(n);
      const meta = {
        bolk_kind: "family",
        bolk_profile_id: profileId,
        bolk_tier: tierFor(n),
        bolk_child_count: String(n),
        // Which children the boxes are for (at most 12 ids, 443 characters).
        bolk_box_child_ids: boxChildIds.join(","), // always set: Stripe merges metadata, so an omitted key would leave the old children on the plan
      };
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        payment_method_types: SUBSCRIPTION_PAYMENT_METHODS,
        line_items: await subscriptionLineItems(n),
        customer_email: email,
        client_reference_id: profileId,
        metadata: meta,
        subscription_data: { metadata: meta },
        ...shippingParams(n),
        success_url: `${SITE}/membership.html?checkout=success`,
        cancel_url: `${SITE}/membership.html?checkout=cancelled`,
      });
      return json({
        url: session.url, session_id: session.id,
        monthly_cents: monthly, tier: tierFor(n),
        lines: receiptLines(n, names),
      });
    }

    // ================================================================
    // GIFT — ONE one-time charge, exact term, NO subscription
    // ================================================================
    if (mode === "gift") {
      const requestedCount = Number(body.child_count ?? 0);
      const requestedNames = Array.isArray(body.box_child_names)
        ? (body.box_child_names as unknown[]).map(String) : [];
      const term = Number(body.term_months);
      const receiverName = String(body.receiver_name || "").trim();
      const receiverEmail = String(body.receiver_email || "").trim().toLowerCase();
      // GIFT BOXES COME OFF GIFTS (Serg, 2026-12-22): a gift is membership/
      // digital only. Refuse any gift request that carries box children —
      // never silently drop them and charge, and never charge for a box.
      if (requestedCount !== 0 || requestedNames.length !== 0) {
        return json({
          error: "gifts are membership only — printed boxes are not available on a gift",
          code: "gift_no_boxes",
        }, 400);
      }
      const n = 0;
      const names: string[] = [];
      if (![1, 2, 3, 6, 12].includes(term)) {
        return json({ error: "term_months must be 1, 2, 3, 6 or 12" }, 400);
      }
      if (!receiverName || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(receiverEmail)) {
        return json({ error: "receiver_name and a valid receiver_email are required" }, 400);
      }
      const monthly = monthlyCents(n);
      const chargedMonths = term === 12 ? 10 : term; // pay 10, receive 12
      const amount = monthly * chargedMonths;

      // The gift row comes FIRST (pending_payment): if the session
      // creation fails, no row survives (we delete it); if payment
      // later fails/expires, the row is marked, never funded.
      const { data: gift, error: gErr } = await admin.from("gifts").insert({
        giver_profile: profileId,
        receiver_name: receiverName,
        receiver_email: receiverEmail,
        child_count: n,
        box_child_names: names,
        tier: tierFor(n),
        monthly_cents: monthly,
        term_months: term,
        charged_months: chargedMonths,
        amount_cents: amount,
        status: "pending_payment",
      }).select("id").single();
      if (gErr || !gift) {
        console.error("gift insert failed", gErr);
        return json({ error: "could not start the gift" }, 500);
      }

      const meta = {
        bolk_kind: "gift",
        bolk_profile_id: profileId,
        bolk_gift_id: gift.id as string,
        bolk_tier: tierFor(n),
        bolk_child_count: String(n),
        bolk_term_months: String(term),
      };
      let session: Stripe.Checkout.Session;
      try {
        session = await stripe.checkout.sessions.create({
          mode: "payment", // <-- one-time. There is no subscription_data
                           //     here, on purpose, ever (Billing-
                           //     Integrity Law). Do not add it.
          payment_method_types: ONE_TIME_PAYMENT_METHODS,
          line_items: [{
            price_data: {
              currency: "usd",
              product_data: {
                name: term === 12
                  ? "Book of Life Kids — a full year of membership, as a gift"
                  : `Book of Life Kids — ${term} month${term > 1 ? "s" : ""} of membership, as a gift`,
              description: `For ${receiverName}'s family — a membership gift: samples and previews, no printed boxes. One payment, no renewal.`,
              },
              unit_amount: amount,
            },
            quantity: 1,
          }],
          customer_email: email,
          client_reference_id: profileId,
          metadata: meta,
          payment_intent_data: { metadata: meta },
          ...shippingParams(n),
          success_url: `${SITE}/membership.html?gift=success`,
          cancel_url: `${SITE}/membership.html?gift=cancelled`,
        });
      } catch (e) {
        await admin.from("gifts").delete().eq("id", gift.id);
        throw e;
      }
      const { error: uErr } = await admin.from("gifts")
        .update({ stripe_checkout_session_id: session.id })
        .eq("id", gift.id);
      if (uErr) console.error("gift session link failed", uErr);

      return json({
        url: session.url, session_id: session.id, gift_id: gift.id,
        amount_cents: amount, monthly_cents: monthly,
        term_months: term, charged_months: chargedMonths,
        tier: tierFor(n), lines: receiptLines(n, names),
      });
    }

    // ================================================================
    // GIFTBOX — a one-time box set for ANOTHER family's child
    // (Serg, approved 2026-12-28). The buyer pays; the receiving
    // parent gets the claim link, gives the address on the claim
    // page, and taps the green light — only then does anything ship.
    // The buyer watches a status and never sees the address.
    // ================================================================
    if (mode === "giftbox") {
      const childFirst = String(body.child_first || "").trim();
      const childLast = String(body.child_last || "").trim();
      const parentEmail = String(body.parent_email || "").trim().toLowerCase();
      if (!childFirst || !childLast || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(parentEmail)) {
        return json({ error: "the child's first and last name and the parent's email are needed" }, 400);
      }
      const role = await callerRole(profileId);
      if (role === "owner") {
        return json({ owner_test: true, giftbox: true, amount_cents: BOX_GIFT_CENTS });
      }
      const { data: row, error: rErr } = await admin.from("box_gifts").insert({
        buyer_profile: profileId,
        child_first: childFirst,
        child_last: childLast,
        parent_email: parentEmail,
        amount_cents: BOX_GIFT_CENTS,
        status: "pending_payment",
      }).select("id, claim_token").single();
      if (rErr || !row) {
        console.error("box gift insert failed", rErr);
        return json({ error: "could not start the gift" }, 500);
      }
      const meta = {
        bolk_kind: "giftbox",
        bolk_profile_id: profileId,
        bolk_giftbox_id: row.id as string,
      };
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        payment_method_types: ONE_TIME_PAYMENT_METHODS,
        line_items: [{ price: BOX_GIFT_PRICE_ID, quantity: 1 }],
        customer_email: email,
        client_reference_id: profileId,
        metadata: meta,
        payment_intent_data: { metadata: meta },
        success_url: `${SITE}/membership.html?giftbox=success`,
        cancel_url: `${SITE}/membership.html?giftbox=cancelled`,
      });
      await admin.from("box_gifts")
        .update({ stripe_session_id: session.id })
        .eq("id", row.id);
      return json({
        url: session.url, session_id: session.id, giftbox_id: row.id,
        amount_cents: BOX_GIFT_CENTS,
        claim_url: `${SITE}/gift-claim.html?g=${row.claim_token}`,
      });
    }

    // The buyer changes the recipient email on an unshipped gift, or
    // takes a refund when the family never claims it. Her status list
    // rides the box_gifts table itself (RLS: her own rows only).
    if (mode === "giftbox_email" || mode === "giftbox_refund") {
      const giftId = String(body.gift_id || "");
      if (!giftId) return json({ error: "gift_id is required" }, 400);
      const { data: row, error: rErr } = await admin.from("box_gifts")
        .select("id, status, claim_token, stripe_payment_intent")
        .eq("id", giftId).eq("buyer_profile", profileId).maybeSingle();
      if (rErr || !row) return json({ error: "gift not found" }, 404);
      if (mode === "giftbox_email") {
        const parentEmail = String(body.parent_email || "").trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(parentEmail)) {
          return json({ error: "a valid parent email is needed" }, 400);
        }
        if (row.status !== "awaiting_address") {
          return json({ error: "the email can only change while the gift waits for the family's address" }, 409);
        }
        await admin.from("box_gifts").update({ parent_email: parentEmail }).eq("id", giftId);
        return json({
          updated: true,
          claim_url: `${SITE}/gift-claim.html?g=${row.claim_token}`,
        });
      }
      // giftbox_refund
      if (row.status !== "awaiting_address" && row.status !== "address_confirmed") {
        return json({ error: "only an unshipped gift can be refunded here" }, 409);
      }
      if (!row.stripe_payment_intent) {
        return json({ error: "the payment is not on record yet — try again in a moment" }, 409);
      }
      await stripe.refunds.create({ payment_intent: row.stripe_payment_intent as string });
      await admin.from("box_gifts").update({ status: "refunded" }).eq("id", giftId);
      return json({ refunded: true });
    }

    // ================================================================
    // TAKEOVER — the receiver continues it herself, on her own card
    // ================================================================
    if (mode === "takeover") {
      const giftId = String(body.gift_id || "");
      if (!giftId) return json({ error: "gift_id is required" }, 400);
      // A paying member can claim a gift while her own plan keeps running.
      // Continuing that gift would bill her twice, so ask Stripe first.
      const { data: own, error: ownErr } = await admin.from("memberships")
        .select("stripe_subscription_id")
        .eq("profile_id", profileId)
        .maybeSingle();
      if (ownErr) {
        console.error("membership lookup failed", ownErr);
        return json({ error: "could not verify membership" }, 500);
      }
      if (own?.stripe_subscription_id &&
          await stripeSubStillBilling(own.stripe_subscription_id as string)) {
        return json({
          error: "You already have a paying membership of your own, so this gift can't be continued on top of it — nothing was charged.",
          code: "already_subscribed",
        }, 409);
      }
      // continue_gift_myself() enforces: caller claimed this gift, the
      // state allows it. It also stamps takeover_state='checkout_opened'
      // and returns the plan + the seamless-switch trial_end. Called
      // through a per-request client carrying the CALLER's JWT, so the
      // RPC's auth.uid() is the receiver — never service_role.
      const asUser = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: `Bearer ${token}` } } },
      );
      const { data: plan, error: rpcErr } = await asUser.rpc(
        "continue_gift_myself", { p_gift: giftId },
      );
      if (rpcErr || !plan) {
        return json({ error: rpcErr?.message || "takeover not available" }, 400);
      }
      const n = Number(plan.child_count) || 0;
      const giftEnd = plan.trial_end ? Number(plan.trial_end) : 0;
      const nowSec = Math.floor(Date.now() / 1000);
      // Stripe refuses a trial that ends less than 48 hours from now. In a
      // gift's last two days the first charge moves to just past 48 hours,
      // so she gets a little extra time and is never charged early.
      const trialEnd = giftEnd > nowSec
        ? Math.max(giftEnd, nowSec + 48 * 3600 + 600) : undefined;
      const meta = {
        bolk_kind: "takeover",
        bolk_profile_id: profileId,
        bolk_gift_id: giftId,
        bolk_tier: tierFor(n),
        bolk_child_count: String(n),
      };
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        payment_method_types: SUBSCRIPTION_PAYMENT_METHODS,
        line_items: await subscriptionLineItems(n),
        customer_email: email,
        client_reference_id: profileId,
        metadata: meta,
        subscription_data: {
          metadata: meta,
          // Her first charge lands when the gift term ends (see above).
          // If the term already ended, no trial_end — she starts now.
          ...(trialEnd ? { trial_end: trialEnd } : {}),
        },
        ...shippingParams(n),
        success_url: `${SITE}/membership.html?takeover=success`,
        cancel_url: `${SITE}/membership.html?takeover=cancelled`,
      });
      return json({
        url: session.url, session_id: session.id, gift_id: giftId,
        monthly_cents: monthlyCents(n), tier: tierFor(n),
        lines: receiptLines(n, Array.isArray(plan.box_child_names)
          ? (plan.box_child_names as string[]) : []),
      });
    }

    // ================================================================================
    // BOOK — ONE personalized book, ONE one-time charge (Serg,
    // 2026-12-22). Not a trial, not a subscription: a payment session
    // for the dated single-book price. The webhook's book arm queues
    // the personalization job for exactly this child + package; the
    // book lands HELD for the Detective, like every generated book.
    // ================================================================================
    if (mode === "book") {
      const childId = String(body.child_id || "");
      const pkg = String(body.package || "");
      const bookPkg = BOOK_PACKAGES[pkg];
      if (!bookPkg) {
        return json({ error: "that book is not available as a single book yet" }, 400);
      }
      const { data: child, error: cErr } = await admin.from("children")
        .select("id, name, lane, birth_date")
        .eq("id", childId).eq("parent_id", profileId).eq("is_parent", false)
        .is("removed_at", null)
        .maybeSingle();
      if (cErr || !child) {
        return json({ error: "pick one of your children first" }, 400);
      }
      // A single book belongs to its lane, and the book is made from
      // the child's birth date — check both BEFORE payment.
      if (child.lane !== bookPkg.lane) {
        return json({ error: `this book is for a child in the ${bookPkg.lane} level — pick a child in that level` }, 400);
      }
      if (!child.birth_date) {
        return json({ error: "add your child's birth date before buying this book" }, 400);
      }
      const birthMs = Date.parse(`${child.birth_date}T12:00:00Z`);
      if (!Number.isFinite(birthMs) || birthMs > Date.now()) {
        return json({ error: "add a valid birth date before buying this book" }, 400);
      }
      const meta = {
        bolk_kind: "book",
        bolk_profile_id: profileId,
        bolk_child_id: child.id as string,
        bolk_package: pkg,
      };
      const session = await stripe.checkout.sessions.create({
        mode: "payment", // <-- one-time. No subscription_data, ever.
        payment_method_types: ONE_TIME_PAYMENT_METHODS,
        line_items: [{ price: bookPriceId(), quantity: 1 }],
        customer_email: email,
        client_reference_id: profileId,
        metadata: meta,
        payment_intent_data: { metadata: meta },
        success_url: `${SITE}/shop.html?book=success`,
        cancel_url: `${SITE}/shop.html?book=cancelled`,
      });
      return json({
        url: session.url, session_id: session.id,
        amount_cents: bookCents(), package: pkg,
        child_name: child.name as string,
      });
    }

  return json({ error: "mode must be 'family', 'gift', 'takeover' or 'book'" }, 400);
  } catch (e) {
    console.error("create-checkout error", e);
    return json({ error: e instanceof Error ? e.message : "checkout failed" }, 500);
  }
});
