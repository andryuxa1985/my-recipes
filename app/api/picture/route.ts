import { NextResponse } from "next/server";
import { gatewayToken, UserError } from "@/lib/extract";
import { sameSite, tooMany } from "@/lib/guard";
import { addPicture, replaceWithAi } from "@/lib/pictures";
import { supabase } from "@/lib/supabase";

export const runtime = "nodejs";
export const maxDuration = 120;

// Finds or makes a picture for a saved recipe, or replaces it with an AI one.
export async function POST(req: Request) {
  try {
    if (!sameSite(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
    if (tooMany(req, "picture", 20)) throw new UserError("Too many pictures in the last hour. Try again later.");
    const { id, replace } = await req.json().catch(() => ({}));
    if (!supabase || typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) throw new UserError("That recipe couldn't be found.");
    const { data: recipe } = await supabase.from("recipes").select("id, title, source_url, ingredients, image_url, image_kind").eq("id", id).maybeSingle();
    if (!recipe) throw new UserError("That recipe couldn't be found.");
    if (replace === true && recipe.image_kind !== "upload") return NextResponse.json(await replaceWithAi(recipe, gatewayToken(req.headers)));
    if (recipe.image_url) return NextResponse.json({ image_url: recipe.image_url, image_kind: recipe.image_kind });
    return NextResponse.json(await addPicture(recipe, gatewayToken(req.headers)));
  } catch (e) {
    if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: 422 });
    console.error("Picture failed", e);
    return NextResponse.json({ error: "The picture couldn't be added. Try again." }, { status: 500 });
  }
}
