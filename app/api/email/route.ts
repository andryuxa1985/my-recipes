import { createHmac, timingSafeEqual } from "node:crypto";
import { after, NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import { addPicture } from "@/lib/pictures";
import { decodeText, extractFromFiles, extractRecipe, gatewayToken, sourceType, UserError, type ExtractedRecipe, type RecipeFile } from "@/lib/extract";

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

const TYPES: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", pdf: "application/pdf" };
type Attachment = { filename?: string | null; content_type?: string | null; size?: number; download_url?: string };

// Downloads pictures and PDFs sent with the email. Tiny images are usually logos in a signature.
async function attachedFiles(emailId: string, key: string): Promise<RecipeFile[]> {
  const res = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(emailId)}/attachments`, { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`Attachments: ${res.status}`);
  const list = ((await res.json()).data || []) as Attachment[];
  const files: RecipeFile[] = [];
  let total = 0;
  // Phones name screenshots by time, so sorting by name puts them in order.
  for (const a of [...list].sort((x, y) => (x.filename || "").localeCompare(y.filename || "", "en", { numeric: true }))) {
    const given = (a.content_type || "").split(";")[0].trim().toLowerCase();
    const mediaType = Object.values(TYPES).includes(given) ? given : TYPES[(a.filename || "").split(".").pop()?.toLowerCase() || ""];
    if (!mediaType || !a.download_url?.startsWith("https://") || (a.size ?? 0) < 8_000 || files.length >= 10) continue;
    if (total + (a.size ?? 0) > 15_000_000) continue;
    const file = await fetch(a.download_url, { signal: AbortSignal.timeout(20_000) });
    if (!file.ok) throw new Error(`Attachment download: ${file.status}`);
    const data = new Uint8Array(await file.arrayBuffer());
    total += data.length;
    files.push({ data, mediaType });
  }
  return files;
}

async function save(importId: string, subject: string, body: string, token: string | null, key: string, retryId?: string) {
  const url = body.match(/https?:\/\/[^\s<>"']+/i)?.[0].replace(/[).,;\]]+$/, "") || "";
  const words = body.replace(/https?:\/\/[^\s<>"']+/gi, " ").trim();
  let files: RecipeFile[] = [], problem = "";
  try { files = await attachedFiles(importId, key); }
  catch (e) { console.error("Attachments failed", e instanceof Error ? e.message : e); problem = "The attached pictures couldn't be opened."; }

  // A long message is probably the recipe itself. Otherwise the pictures or the link hold it.
  const one = async (from: { text?: string; url?: string }) => [await extractRecipe(from, token)];
  const attempts: (() => Promise<ExtractedRecipe[]>)[] = [];
  if (words.length > 200) attempts.push(() => one({ text: words }));
  if (files.length) attempts.push(() => extractFromFiles(files, words.slice(0, 200), token));
  if (url) attempts.push(() => one({ url }));
  if (!attempts.length) attempts.push(() => one({ text: words }));

  let recipes: ExtractedRecipe[] = [];
  for (const attempt of attempts) {
    try { recipes = await attempt(); if (recipes.length) break; }
    catch (e) {
      problem ||= e instanceof UserError ? e.message : "Something went wrong while reading it.";
      if (!(e instanceof UserError)) console.error("Email import failed", e);
    }
  }
  // The site is public, so text from the email itself (signatures, phone numbers) is never saved here.
  const name = subject.replace(/^((re|fwd?):\s*)+/i, "").trim().replace(/^watch\s+["“](.+)["”]\s+on youtube$/i, "$1").replace(/^sent from .*$/i, "");
  const rows: (Partial<ExtractedRecipe> & { title: string })[] = recipes.length ? recipes : [{ title: name || "Recipe from email", category: "Uncategorized", ingredients: [], instructions: [], notes: `This recipe couldn't be read automatically. ${problem}` }];
  for (const [n, row] of rows.entries()) {
    const fields = { ...row, title: row.title || "Recipe from email", source_url: url || null, source_type: sourceType(url), needs_review: true, import_id: n ? `${importId}#${n + 1}` : importId };
    const table = supabase!.from("recipes");
    const { data: saved, error } = await (n === 0 && retryId ? table.update(fields).eq("id", retryId) : table.insert(fields)).select("id, title, source_url, ingredients, image_url").single();
    if (error && error.code !== "23505") console.error("Could not save emailed recipe", error.message);
    if (!saved || saved.image_url) continue;
    // Without a readable recipe, use a photo from the link only.
    try { await addPicture(saved, token, recipes.length > 0); }
    catch (e) { console.error("Could not add a picture", e instanceof Error ? e.message : e); }
  }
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
  // Resend can deliver the same event twice. A recipe that couldn't be read is tried again.
  const { data: existing } = await supabase.from("recipes").select("id, ingredients, instructions, needs_review").eq("import_id", id).limit(1);
  const old = existing?.[0];
  if (old && (!old.needs_review || old.ingredients?.length || old.instructions?.length)) return NextResponse.json({ ok: true });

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
  after(() => save(id, String(email.subject || ""), plainText(email), token, key, old?.id));
  return NextResponse.json({ ok: true });
}
