import { NextResponse } from "next/server";
import { UserError } from "@/lib/extract";
import { sameSite, tooMany } from "@/lib/guard";
import { overLimit, storePicture, UPLOADS_PER_DAY } from "@/lib/pictures";

export const runtime = "nodejs";
export const maxDuration = 30;

// Stores a photo chosen by the visitor. The page shrinks it before sending.
export async function POST(req: Request) {
  try {
    if (!sameSite(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
    if (tooMany(req, "upload", 20) || await overLimit("upload", UPLOADS_PER_DAY)) throw new UserError("Today's limit for photos has been reached. Try again tomorrow.");
    const data = new Uint8Array(await req.arrayBuffer());
    if (!data.length || data.length > 4_000_000) throw new UserError("That photo is too large.");
    return NextResponse.json({ image_url: await storePicture("upload", data), image_kind: "upload" });
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 422 });
    console.error("Upload failed", e);
    return NextResponse.json({ error: "The photo couldn't be saved. Try again." }, { status: 500 });
  }
}
