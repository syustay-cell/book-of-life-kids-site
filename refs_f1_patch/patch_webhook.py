#!/usr/bin/env python3
"""TEMP patch tool for the F1 tier gate (deleted right after it runs)."""
from pathlib import Path

p = Path("supabase/functions/stripe-webhook/index.ts")
s = p.read_text(encoding="utf-8")


def rep(old: str, new: str) -> None:
    global s
    n = s.count(old)
    assert n == 1, f"expected 1 match, got {n}: {old[:80]!r}"
    s = s.replace(old, new, 1)


# A) header note
rep(
    "// stripe-webhook \u2014 Stripe \u2192 memberships sync (v4, 2026-12-22)\n",
    """// =====================================================================
// F1 TIER GATE (2026-12-22, Code Detective sweep 1) \u2014 candidate, NOT DEPLOYED
// Full-book generation must never queue for a $10 Member cycle:
//   * the membership queue paths (checkout.session.completed family arm,
//     invoice.paid renewal) queue ONLY when the membership tier is
//     'plus' or the profile role is 'owner' (profileIsOwner below);
//   * the $15 one-time BOOK arm (recordBookJob) is NOT a membership
//     cycle: it records the cycle with p_tier = null and is never gated;
//   * the database enforces the same rule in queue_personalization_job()
//     (migration 20261222-03-personalization-tier-gate.sql).
// =====================================================================
// stripe-webhook \u2014 Stripe \u2192 memberships sync (v4, 2026-12-22)
""",
)

# B) book arm: no membership tier on the cycle; never gated
rep(
    """  const cycleId = s.id;
  let tier: string | null = null;
  try {
    const { data: memRow } = await admin.from("memberships")
      .select("tier").eq("profile_id", profileId).maybeSingle();
    tier = (memRow?.tier as string) || null;
""",
    """  const cycleId = s.id;
  // F1 TIER GATE: a bought book is NOT a membership cycle \u2014 the cycle
  // carries no membership tier (null) and is never gated. A bought book
  // belongs to its buyer, whatever her membership tier.
  const tier: string | null = null;
  try {
""",
)

# C) helper
rep(
    "// recordGenerationJob \u2014 the whole queue branch. It runs LAST, after the\n",
    """// F1 TIER GATE helper \u2014 the owner by role may queue a membership cycle
// even on the Member tier; everyone else needs tier 'plus'.
async function profileIsOwner(profileId: string): Promise<boolean> {
  const { data } = await admin.from("profiles").select("role")
    .eq("id", profileId).maybeSingle();
  return data?.role === "owner";
}

// recordGenerationJob \u2014 the whole queue branch. It runs LAST, after the
""",
)

# D) checkout.session.completed family arm
rep(
    """          const { data: memRow } = await admin.from("memberships")
            .select("tier").eq("profile_id", pid).maybeSingle();
          // Newer API versions moved this under collected_information.
          const ship = (s as unknown as {
            collected_information?: { shipping_details?: typeof s.shipping_details };
          }).collected_information?.shipping_details || s.shipping_details;
          const shipAddr = ship?.address || s.customer_details?.address || null;
          await recordGenerationJob({
            cycleId: typeof s.invoice === "string" ? s.invoice : s.id,
            profileId: pid,
            tier: (memRow?.tier as string) || null,
            source: "checkout",
            stripeRef: s.id,
            shipName: ship?.name || s.customer_details?.name || null,
            shipAddress: shipAddr,
            shipTo: shipAddr ? {
              ship_name: ship?.name || s.customer_details?.name || "",
              address1: shipAddr.line1 || "",
              address2: shipAddr.line2 || "",
              city: shipAddr.city || "",
              state: shipAddr.state || "",
              postal_code: shipAddr.postal_code || "",
              country: shipAddr.country || "",
            } : null,
          });
""",
    """          const { data: memRow } = await admin.from("memberships")
            .select("tier").eq("profile_id", pid).maybeSingle();
          const tier = (memRow?.tier as string) || null;
          // F1 TIER GATE: a $10 Member cycle never queues full books.
          // Member Plus, or the owner by role, does.
          if (tier !== "plus" && !(await profileIsOwner(pid))) {
            console.log("personalization: membership tier is not Plus; full-book generation not queued", pid, tier);
          } else {
            // Newer API versions moved this under collected_information.
            const ship = (s as unknown as {
              collected_information?: { shipping_details?: typeof s.shipping_details };
            }).collected_information?.shipping_details || s.shipping_details;
            const shipAddr = ship?.address || s.customer_details?.address || null;
            await recordGenerationJob({
              cycleId: typeof s.invoice === "string" ? s.invoice : s.id,
              profileId: pid,
              tier,
              source: "checkout",
              stripeRef: s.id,
              shipName: ship?.name || s.customer_details?.name || null,
              shipAddress: shipAddr,
              shipTo: shipAddr ? {
                ship_name: ship?.name || s.customer_details?.name || "",
                address1: shipAddr.line1 || "",
                address2: shipAddr.line2 || "",
                city: shipAddr.city || "",
                state: shipAddr.state || "",
                postal_code: shipAddr.postal_code || "",
                country: shipAddr.country || "",
              } : null,
            });
          }
""",
)

# E) invoice.paid renewal arm
rep(
    """          await recordGenerationJob({
            cycleId: inv.id,
            profileId: mem.profile_id as string,
            tier: (mem.tier as string) || null,
            source: "renewal",
            stripeRef: inv.id,
          });
""",
    """          const tier = (mem.tier as string) || null;
          // F1 TIER GATE: a $10 Member renewal never queues full books.
          // Member Plus, or the owner by role, does.
          if (tier !== "plus" && !(await profileIsOwner(mem.profile_id as string))) {
            console.log("personalization: renewal tier is not Plus; full-book generation not queued", mem.profile_id, tier);
          } else {
            await recordGenerationJob({
              cycleId: inv.id,
              profileId: mem.profile_id as string,
              tier,
              source: "renewal",
              stripeRef: inv.id,
            });
          }
""",
)

p.write_text(s, encoding="utf-8")
print("patched", p, len(s), "bytes")
