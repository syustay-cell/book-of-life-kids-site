// welcome-email — the automatic welcome (2026-12-21, Serg's ruling:
// every arrival gets a warm welcome — "that's how we catch clients").
// Fired by a Supabase Database Webhook on INSERT into public.profiles
// (every new account gets a profiles row at signup). Sends exactly ONE
// welcome email per account through the Resend API, from
// hello@bookoflifekids.com — the same sender as the site's auth mail.
//
// Exactly-once: public.profiles.welcomed_at is the guard. The function
// CLAIMS the row first (one atomic conditional UPDATE — only the caller
// that flips welcomed_at from NULL may send), and if the Resend send
// then fails it UN-claims (welcomed_at back to NULL) and returns 500,
// so the webhook's retry can try again. A retried or duplicated webhook
// for an already-welcomed profile returns 200 without sending. See
// welcome-log.sql for the columns and RUNBOOK.md for the setup.
//
// Auth: database webhooks carry no user JWT, so this function deploys
// with JWT verification OFF and gates on a shared-secret header
// instead: the webhook is configured to send `x-welcome-secret`, and
// it is compared here against WELCOME_WEBHOOK_SECRET in constant time.
// Secrets (Supabase Edge Function secrets): RESEND_API_KEY,
// WELCOME_WEBHOOK_SECRET. SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are
// provided by the platform.
import { createClient } from "npm:@supabase/supabase-js@2";

const admin = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
);

const FROM = "Book of Life Kids <hello@bookoflifekids.com>";
const REPLY_TO = "hello@bookoflifekids.com";
const SITE = "https://bookoflifekids.com";

// Constant-time string comparison (no early exit on mismatch).
function secretsMatch(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) {
    diff |= (ea[i % ea.length] ?? 0) ^ (eb[i % eb.length] ?? 0);
  }
  return diff === 0;
}

function firstName(displayName: unknown): string {
  if (typeof displayName !== "string") return "";
  return displayName.trim().split(/\s+/)[0] || "";
}

// This week's Parasha name, when the manager has set one in
// public.settings (key 'current_parsha_name'). Optional by design:
// absent or unreadable, the copy falls back to words that stay true.
async function currentParsha(): Promise<string> {
  try {
    const { data } = await admin
      .from("settings")
      .select("value")
      .eq("key", "current_parsha_name")
      .maybeSingle();
    const v = (data as { value?: unknown } | null)?.value;
    if (typeof v === "string" && v.trim()) return v.trim();
    if (v && typeof v === "object" && "name" in (v as Record<string, unknown>)) {
      const n = (v as Record<string, unknown>).name;
      if (typeof n === "string" && n.trim()) return n.trim();
    }
  } catch (_) { /* the fallback copy carries it */ }
  return "";
}

function emailHtml(name: string, parsha: string): string {
  const greeting = name ? `Shalom, ${name} — and welcome.` : "Shalom, and welcome.";
  const parshaLine = parsha
    ? `This week's Parasha is <strong>${parsha}</strong>, and its book is waiting for your family in the Books room — the first pages are open to you right now.`
    : `This week's Parasha book is waiting for your family in the Books room — the first pages are open to you right now.`;
  return `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f7ecd2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f7ecd2;">
  <tr><td align="center" style="padding:28px 12px;">
    <table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background-color:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e7d9b8;">
      <tr>
        <td style="background-color:#1f7a45;padding:20px 28px 16px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="color:#f7ecd2;font-family:Georgia,'Times New Roman',serif;font-size:21px;font-weight:bold;">Book of Life Kids</td>
              <td align="right" style="color:#b8860b;font-size:14px;">&#1489;&#1470;&#1492;</td>
            </tr>
          </table>
          <div style="color:#b8860b;font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:2px;padding-top:4px;">TORAH, ONE LETTER AT A TIME</div>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 28px 8px;color:#333026;font-family:Georgia,'Times New Roman',serif;font-size:16px;line-height:1.65;">
          <p style="margin:0 0 14px;font-size:19px;color:#1f7a45;"><strong>${greeting}</strong></p>
          <p style="margin:0 0 14px;">We're so glad your family is here. Your free <strong>Sprout</strong> membership is already open — no card, nothing to buy. It comes with the Classroom, where your children meet the Hebrew letters one at a time, hear them read aloud, trace them, and earn their stars.</p>
          <p style="margin:0 0 14px;">${parshaLine}</p>
          <p style="margin:0 0 6px;">One small step will make it theirs: add your first child, and the Classroom will greet them by name, with their own teacher and their own progress to grow.</p>
        </td>
      </tr>
      <tr>
        <td align="center" style="padding:10px 28px 6px;">
          <a href="${SITE}/classroom.html" style="display:inline-block;background-color:#2e9e5b;color:#ffffff;font-family:Arial,Helvetica,sans-serif;font-size:16px;font-weight:bold;text-decoration:none;padding:13px 30px;border-radius:999px;">Open the Classroom</a>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 28px 26px;color:#6b4f26;font-family:Georgia,'Times New Roman',serif;font-size:14px;line-height:1.6;">
          <p style="margin:0;">Questions, or just want to say shalom? Reply to this email — a person reads it.</p>
          <p style="margin:12px 0 0;">With blessings,<br><strong>Book of Life Kids</strong><br><a href="${SITE}" style="color:#b8860b;text-decoration:none;">bookoflifekids.com</a></p>
        </td>
      </tr>
    </table>
    <div style="color:#a08c5a;font-family:Arial,Helvetica,sans-serif;font-size:11px;padding-top:14px;">You're receiving this because you created a free account at bookoflifekids.com.</div>
  </td></tr>
</table>
</body>
</html>`;
}

function emailText(name: string, parsha: string): string {
  const greeting = name ? `Shalom, ${name} — and welcome.` : "Shalom, and welcome.";
  const parshaLine = parsha
    ? `This week's Parasha is ${parsha}, and its book is waiting for your family in the Books room — the first pages are open to you right now.`
    : `This week's Parasha book is waiting for your family in the Books room — the first pages are open to you right now.`;
  return [
    greeting,
    "",
    "We're so glad your family is here. Your free Sprout membership is already open — no card, nothing to buy. It comes with the Classroom, where your children meet the Hebrew letters one at a time, hear them read aloud, trace them, and earn their stars.",
    "",
    parshaLine,
    "",
    "One small step will make it theirs: add your first child, and the Classroom will greet them by name, with their own teacher and their own progress to grow.",
    "",
    `Open the Classroom: ${SITE}/classroom.html`,
    "",
    "Questions, or just want to say shalom? Reply to this email — a person reads it.",
    "",
    "With blessings,",
    "Book of Life Kids",
    SITE,
    "",
    "You're receiving this because you created a free account at bookoflifekids.com.",
  ].join("\n");
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });

  // Gate: the shared-secret header the database webhook is configured
  // to send. No valid secret, no work — and no hint about why.
  const expected = Deno.env.get("WELCOME_WEBHOOK_SECRET") || "";
  const given = req.headers.get("x-welcome-secret") || "";
  if (!expected || !given || !secretsMatch(given, expected)) {
    return new Response("unauthorized", { status: 401 });
  }

  let payload: Record<string, unknown>;
  try {
    payload = await req.json();
  } catch (_) {
    return new Response("bad payload", { status: 400 });
  }

  // Only a profiles INSERT is a welcome moment; anything else the
  // webhook might ever send is acknowledged and ignored.
  if (payload.type !== "INSERT" || payload.table !== "profiles" ||
      payload.schema !== "public") {
    return new Response(JSON.stringify({ skipped: "not a profiles insert" }),
      { status: 200, headers: { "Content-Type": "application/json" } });
  }

  const record = (payload.record || {}) as Record<string, unknown>;
  const profileId = typeof record.id === "string" ? record.id : "";
  const email = typeof record.email === "string" ? record.email.trim() : "";
  if (!profileId || !email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    // An obviously-invalid row can never be welcomed; 200 so the
    // webhook does not retry it forever.
    console.log("welcome skipped: invalid record", profileId || "(no id)");
    return new Response(JSON.stringify({ skipped: "invalid record" }),
      { status: 200, headers: { "Content-Type": "application/json" } });
  }

  // CLAIM: exactly one caller flips welcomed_at from NULL. If the row
  // comes back empty, this profile was already welcomed (or is being
  // welcomed by a concurrent retry) — send nothing.
  const claimedAt = new Date().toISOString();
  const { data: claimed, error: claimErr } = await admin
    .from("profiles")
    .update({ welcomed_at: claimedAt })
    .eq("id", profileId)
    .is("welcomed_at", null)
    .select("id");
  if (claimErr) {
    console.error("welcome claim failed", claimErr);
    return new Response("claim failed", { status: 500 });
  }
  if (!claimed || claimed.length === 0) {
    return new Response(JSON.stringify({ skipped: "already welcomed" }),
      { status: 200, headers: { "Content-Type": "application/json" } });
  }

  // SEND: one welcome via Resend. The browser-like User-Agent matters:
  // Resend's Cloudflare front door rejects default script signatures.
  try {
    const parsha = await currentParsha();
    const name = firstName(record.display_name);
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${Deno.env.get("RESEND_API_KEY")!}`,
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (Book of Life Kids welcome-email)",
      },
      body: JSON.stringify({
        from: FROM,
        to: [email],
        reply_to: REPLY_TO,
        subject: "Welcome to Book of Life Kids 🌿",
        html: emailHtml(name, parsha),
        text: emailText(name, parsha),
      }),
    });
    if (!res.ok) {
      throw new Error(`resend ${res.status}: ${await res.text()}`);
    }
    const sent = (await res.json()) as { id?: string };
    if (sent.id) {
      await admin.from("profiles")
        .update({ welcome_email_id: sent.id })
        .eq("id", profileId);
    }
    console.log("welcome sent", profileId, sent.id || "");
    return new Response(JSON.stringify({ welcomed: profileId }),
      { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (e) {
    // UN-CLAIM so the webhook's retry (or a manual re-fire) can send.
    await admin.from("profiles")
      .update({ welcomed_at: null })
      .eq("id", profileId)
      .eq("welcomed_at", claimedAt);
    console.error("welcome send failed", e);
    return new Response("send failed", { status: 500 });
  }
});
