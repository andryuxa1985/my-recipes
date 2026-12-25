import { NextResponse } from "next/server";
import { extractRecipe, gatewayToken, UserError } from "@/lib/extract";

export const runtime = "nodejs";
export const maxDuration = 60;

// Light protection against repeated use. It resets whenever the server restarts.
const hits = new Map<string, number[]>();
function tooMany(ip: string) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter(t => now - t < 3_600_000);
  recent.push(now);
  if (hits.size > 5000) hits.clear();
  hits.set(ip, recent);
  return recent.length > 30;
}

export async function POST(req: Request) {
  try {
    const origin = req.headers.get("origin");
    if (!origin || new URL(origin).host !== req.headers.get("host")) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
    if (tooMany(req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown")) throw new UserError("Too many imports in the last hour. Try again later.");

    const body = await req.json().catch(() => ({}));
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const url = typeof body.url === "string" ? body.url.trim() : "";
    if (!text && !url) throw new UserError("Add a recipe link or paste the recipe text first.");

    const recipe = await extractRecipe({ text, url }, gatewayToken(req.headers));
    return NextResponse.json({ recipe });
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 422 });
    console.error("Import failed", e);
    return NextResponse.json({ error: "Something went wrong while importing. Try again." }, { status: 500 });
  }
}
