import { NextResponse } from "next/server";
import { extractRecipe, gatewayToken, UserError, youtubeId } from "@/lib/extract";
import { sameSite, tooMany } from "@/lib/guard";

export const runtime = "nodejs";
export const maxDuration = 240;

export async function POST(req: Request) {
  try {
    if (!sameSite(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
    if (tooMany(req, "import", 30)) throw new UserError("Too many imports in the last hour. Try again later.");

    const body = await req.json().catch(() => ({}));
    const text = typeof body.text === "string" ? body.text.trim() : "";
    const url = typeof body.url === "string" ? body.url.trim() : "";
    if (!text && !url) throw new UserError("Add a recipe link or paste the recipe text first.");

    if (!text && youtubeId(url) && tooMany(req, "video", 10)) throw new UserError("Too many videos in the last hour. Try again later.");
    const recipe = await extractRecipe({ text, url }, gatewayToken(req.headers));
    return NextResponse.json({ recipe });
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 422 });
    console.error("Import failed", e);
    return NextResponse.json({ error: "Something went wrong while importing. Try again." }, { status: 500 });
  }
}
