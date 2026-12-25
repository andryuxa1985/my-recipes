import { createHmac, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { addPicture } from "@/lib/pictures";
import { decodeText, extractRecipe, gatewayToken, sourceType, UserError, type ExtractedRecipe } from "@/lib/extract";

export const runtime = "nodejs";
export const maxDuration = 300;

// Checks that the request really came from Resend (Svix signature scheme).
function verified(payload: string, headers: Headers, secret: string) {
  const id = headers.get("svix-id"), timestamp = headers.get("svix-timestamp"), signatures = headers.get("svix-signature");
  if (!id || !timestamp || !signatures || !(Math.abs(Date.now() / 1000 - Number(timestamp)) < 300)) return false;
  const expected = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64")).update(`${id}.${timestamp}.${payload}`).digest();
  return signatures.split(" ").some(s => {
    const [version, value] = s.split(",");
    const given = Buffer.from(value || "", "base64");
    return version === "v1" && given.length === expected.length && timingSafeEqual(given, expected);
  });
}

function address(from: string) {
  return (from.match(/<([^<>]+)>\s*$/)?.[1] ?? from).trim().toLowerCase();
}

function plainText(email: { text?: string | null; html?: string | null }) {
  if (email.text?.trim()) return email.text.trim();
  return decodeText((email.html || "")
    .replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<a\b[^>]*href=["'](https?:[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, "$2 $1 ")
    .replace(/<\/(p|div|li|h\d|tr)>|<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")).trim();
}

async function save(importId: string, subject: string, body: string, token: string | null) {
  const url = body.match(/https?:\/\/[^\s<>"']+/i)?.[0].replace(/[).,;\]]+$/, "") || "";
  const words = body.replace(/https?:\/\/[^\s<>"']+/gi, " ").trim();
  // A long message is probably the recipe itself; a short one is just a link.
  const attempts = words.length > 200 ? [{ text: words }, ...(url ? [{ url }] : [])] : url ? [{ url }] : [{ text: words }];

  let recipe: ExtractedRecipe | null = null, problem = "";
  for (const attempt of attempts) {
    try { recipe = await extractRecipe(attempt, token); break; }
    catch (e) {
      problem ||= e instanceof UserError ? e.message : "Something went wrong while reading it.";
      if (!(e instanceof UserError)) console.error("Email import failed", e);
    }
  }
  // The site is public, so text from the email itself (signatures, phone numbers) is never saved here.
  const name = subject.replace(/^((re|fwd?):\s*)+/i, "").trim().replace(/^watch\s+["“](.+)["”]\s+on youtube$/i, "$1");
  const row = recipe ?? { title: name || "Recipe from email", category: "Uncategorized", ingredients: [], instructions: [], notes: `This recipe couldn't be read automatically. ${problem}` };
  const { data: saved, error } = await supabase!.from("recipes").insert({ ...row, title: row.title || "Recipe from email", source_url: url || null, source_type: sourceType(url), needs_review: true, import_id: importId }).select("id, title, source_url, ingredients").single();
  if (error && error.code !== "23505") console.error("Could not save emailed recipe", error.message);
  if (!saved) return;
  // Without a readable recipe, use a photo from the link only.
  try { await addPicture(saved, token, !!recipe); }
  catch (e) { console.error("Could not add a picture", e instanceof Error ? e.message : e); }
}

export async function POST(req: Request) {
  const { RESEND_API_KEY: key, RESEND_WEBHOOK_SECRET: secret, ALLOWED_SENDERS: senders } = process.env;
  if (!key || !secret || !senders || !supabase) return NextResponse.json({ error: "Email import isn't set up." }, { status: 503 });

  const payload = await req.text();
  if (!verified(payload, req.headers, secret)) return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  const event = JSON.parse(payload);
  const id = event.data?.email_id;
  if (event.type !== "email.received" || !id) return NextResponse.json({ ok: true });

  const allowed = senders.split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  if (!allowed.includes(address(String(event.data.from || "")))) {
    console.log("Ignored an email from a sender that isn't on the list.");
    return NextResponse.json({ ok: true });
  }
  // Resend can deliver the same event twice.
  const { data: existing } = await supabase.from("recipes").select("id").eq("import_id", id).limit(1);
  if (existing?.length) return NextResponse.json({ ok: true });

  const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(id)}`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) {
    console.error("Resend error", res.status, (await res.text()).slice(0, 300));
    return NextResponse.json({ error: "Could not read the email." }, { status: 502 }); // Resend tries again later.
  }
  const email = await res.json();
  if (/fail/i.test(JSON.stringify(email.authentication?.dmarc ?? ""))) {
    console.log("Ignored an email that failed the sender check.");
    return NextResponse.json({ ok: true });
  }

  const token = gatewayToken(req.headers);
  after(() => save(id, String(email.subject || ""), plainText(email), token));
  return NextResponse.json({ ok: true });
}
