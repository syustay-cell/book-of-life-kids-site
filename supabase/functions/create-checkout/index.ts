// create-checkout — the calculator IS the buy path (2026-12-21, PREP —
// not deployed). One authenticated endpoint behind every membership
// purchase button on the site:
//
//   mode 'family'   -> a Stripe SUBSCRIPTION Checkout Session for the
//                      caller's own family, priced by the calculator
//                      rules recomputed HERE (never a client total).
//   mode 'gift'     -> a one-time PAYMENT Checkout Session for exactly
//                      the chosen term. Billing-Integrity Law: NO
//                      subscription object is created on the giver,
//                      no renewal exists, the term end is hard. A
//                      public.gifts row is written first
//                      (status 'pending_payment'); the webhook's
//                      activate_gift() funds it when paid.
//   mode 'takeover' -> the gift RECEIVER's own subscription session
//                      ("Continue it myself"): her card, her click,
//                      subscription_data.trial_end = the gift's
//                      ends_at so her first charge lands exactly when
//                      the gift term ends — seamless, never doubled.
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
const MEMBER_PRICE_ID = "price_1UottRKmpdjwBG8daRjJw8ct"; // $10/mo Member
const PLUS_PRODUCT_ID = "prod_Vqb5V7F9YgZufv";             // Member Plus
const DEAL_PRICE_ID = "price_1UpaC1KmpdjwBG8dN8Jze6k4";   // $100/mo deal
const BOOK_PRICE_ID = "price_1UpaG3KmpdjwBG8dZi3JOg1n";   // $15 one-time book
const BOOK_CENTS = 1500;
// The single-book packages the generator can actually make today
// (its registered books.json set). A package outside this list is
// refused here, so a paid order can never name an unmakeable book.
const BOOK_PACKAGES: Record<string, string> = {
  "vayechi-5-12": "Parshas Vayechi",
  "vayigash-5-12": "Parshas Vayigash",
};
const SITE = "https://bookoflifekids.com";

const MEMBER_CENTS = 1000;
const BOX_CENTS = 3600;
const DEAL_CENTS = 10000;
const STRETCH_CENTS = 3300;
const MAX_CHILDREN = 12;

function monthlyCents(n: number): number {
  if (n <= 0) return MEMBER_CENTS;
  if (n === 1) return MEMBER_CENTS + BOX_CENTS;
  if (n === 2) return MEMBER_CENTS + 2 * BOX_CENTS;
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
  if (n <= 0) return [{ label: "Family membership", cents: MEMBER_CENTS }];
  if (n <= 2) {
    const lines: Line[] = [{ label: "Family membership", cents: MEMBER_CENTS }];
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
  if (n <= 0) return [{ price: MEMBER_PRICE_ID, quantity: 1 }];
  if (n <= 2) {
    return [
      { price: MEMBER_PRICE_ID, quantity: 1 },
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

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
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
    // FAMILY — her own subscription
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
      const monthly = monthlyCents(n);
      const meta = {
        bolk_kind: "family",
        bolk_profile_id: profileId,
        bolk_tier: tierFor(n),
        bolk_child_count: String(n),
      };
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        line_items: await subscriptionLineItems(n),
        customer_email: email,
        client_reference_id: profileId,
        metadata: meta,
        subscription_data: { metadata: meta },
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
      const n = Number(body.child_count);
      const names = Array.isArray(body.box_child_names)
        ? (body.box_child_names as unknown[]).map(String).slice(0, MAX_CHILDREN) : [];
      const term = Number(body.term_months);
      const receiverName = String(body.receiver_name || "").trim();
      const receiverEmail = String(body.receiver_email || "").trim().toLowerCase();
      if (!Number.isInteger(n) || n < 0 || n > MAX_CHILDREN) {
        return json({ error: "child_count out of range" }, 400);
      }
      if (names.length !== n) {
        return json({ error: "box_child_names must name every box child" }, 400);
      }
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
          line_items: [{
            price_data: {
              currency: "usd",
              product_data: {
                name: term === 12
                  ? "Book of Life Kids — a full year of membership, as a gift"
                  : `Book of Life Kids — ${term} month${term > 1 ? "s" : ""} of membership, as a gift`,
                description: `For ${receiverName}'s family — one payment, no renewal.`,
              },
              unit_amount: amount,
            },
            quantity: 1,
          }],
          customer_email: email,
          client_reference_id: profileId,
          metadata: meta,
          payment_intent_data: { metadata: meta },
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
    // TAKEOVER — the receiver continues it herself, on her own card
    // ================================================================
    if (mode === "takeover") {
      const giftId = String(body.gift_id || "");
      if (!giftId) return json({ error: "gift_id is required" }, 400);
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
      const trialEnd = plan.trial_end ? Number(plan.trial_end) : undefined;
      const meta = {
        bolk_kind: "takeover",
        bolk_profile_id: profileId,
        bolk_gift_id: giftId,
        bolk_tier: tierFor(n),
        bolk_child_count: String(n),
      };
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        line_items: await subscriptionLineItems(n),
        customer_email: email,
        client_reference_id: profileId,
        metadata: meta,
        subscription_data: {
          metadata: meta,
          // Her first charge lands exactly when the gift term ends.
          // If the term already ended, no trial_end — she starts now.
          ...(trialEnd && trialEnd > Math.floor(Date.now() / 1000)
            ? { trial_end: trialEnd } : {}),
        },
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

    // ================================================================
    // BOOK — ONE personalized book, ONE one-time charge (Serg,
    // 2026-12-22). Not a trial, not a subscription: a payment session
    // for the $15 catalog price. The webhook's book arm queues the
    // personalization job for exactly this child + package; the book
    // lands HELD for the Detective, like every generated book.
    // ================================================================
    if (mode === "book") {
      const childId = String(body.child_id || "");
      const pkg = String(body.package || "");
      if (!BOOK_PACKAGES[pkg]) {
        return json({ error: "that book is not available as a single book yet" }, 400);
      }
      const { data: child, error: cErr } = await admin.from("children")
        .select("id, name")
        .eq("id", childId).eq("parent_id", profileId).eq("is_parent", false)
        .maybeSingle();
      if (cErr || !child) {
        return json({ error: "pick one of your children first" }, 400);
      }
      const meta = {
        bolk_kind: "book",
        bolk_profile_id: profileId,
        bolk_child_id: child.id as string,
        bolk_package: pkg,
      };
      const session = await stripe.checkout.sessions.create({
        mode: "payment", // <-- one-time. No subscription_data, ever.
        line_items: [{ price: BOOK_PRICE_ID, quantity: 1 }],
        customer_email: email,
        client_reference_id: profileId,
        metadata: meta,
        payment_intent_data: { metadata: meta },
        success_url: `${SITE}/shop.html?book=success`,
        cancel_url: `${SITE}/shop.html?book=cancelled`,
      });
      return json({
        url: session.url, session_id: session.id,
        amount_cents: BOOK_CENTS, package: pkg,
        child_name: child.name as string,
      });
    }

    return json({ error: "mode must be 'family', 'gift', 'takeover' or 'book'" }, 400);
  } catch (e) {
    console.error("create-checkout error", e);
    return json({ error: e instanceof Error ? e.message : "checkout failed" }, 500);
  }
});
