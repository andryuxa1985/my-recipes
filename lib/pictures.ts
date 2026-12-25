import { list, put } from "@vercel/blob";
import { supabase } from "@/lib/supabase";
import { checkPublic, decodeText, fetchPage, findRecipe, UserError } from "@/lib/extract";

// An image model covered by Vercel AI Gateway's free monthly credit (about 2 cents a picture).
const IMAGE_MODEL = "recraft/recraft-v2";
// The site has no login, so these limits protect the free credit and storage.
export const AI_PICTURES_PER_DAY = 10;
export const UPLOADS_PER_DAY = 30;

export type Picture = { image_url: string; image_kind: "link" | "ai" };
type RecipeForPicture = { id: string; title: string; source_url?: string | null; ingredients?: { name: string }[] | null };

function imageType(b: Uint8Array) {
  if (b[0] === 0xff && b[1] === 0xd8) return { ext: "jpg", type: "image/jpeg" };
  if (b[0] === 0x89 && b[1] === 0x50) return { ext: "png", type: "image/png" };
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return { ext: "webp", type: "image/webp" };
  return null;
}

export async function storePicture(folder: "ai" | "upload", data: Uint8Array) {
  const kind = imageType(data);
  if (!kind) throw new UserError("That file isn't a picture the site can use. Try a JPG or PNG.");
  const { url } = await put(`${folder}/${today()}/picture.${kind.ext}`, Buffer.from(data), { access: "public", contentType: kind.type, addRandomSuffix: true });
  return url;
}

const today = () => new Date().toISOString().slice(0, 10);
export async function overLimit(folder: "ai" | "upload", dailyLimit: number) {
  const { blobs } = await list({ prefix: `${folder}/${today()}/`, limit: dailyLimit });
  return blobs.length >= dailyLimit;
}

async function isPicture(address: string) {
  try {
    const url = new URL(address);
    await checkPublic(url);
    const res = await fetch(url, { signal: AbortSignal.timeout(8_000), headers: { "user-agent": "Mozilla/5.0 (compatible; MyRecipes/1.0)", accept: "image/*" } });
    await res.body?.cancel();
    return res.ok && /^image\//i.test(res.headers.get("content-type") || "");
  } catch { return false; }
}

function pageImages(html: string, page: string) {
  const found: string[] = [];
  const add = (v: unknown): void => {
    if (typeof v === "string") found.push(v);
    else if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === "object") add((v as { url?: unknown }).url);
  };
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { add(findRecipe(JSON.parse(m[1].trim()))?.image); } catch { /* ignore broken data */ }
  }
  for (const m of html.matchAll(/<meta[^>]+(?:og:image|twitter:image)["'][^>]*>/gi)) {
    const c = m[0].match(/content=("([^"]*)"|'([^']*)')/i);
    if (c) add(decodeText(c[2] ?? c[3] ?? ""));
  }
  const urls = found.flatMap(f => { try { const u = new URL(f.trim(), page); u.protocol = "https:"; return [u.href]; } catch { return []; } });
  return [...new Set(urls)].slice(0, 4);
}

async function pictureFromLink(link: string): Promise<string | null> {
  let url: URL;
  try { url = new URL(link); } catch { return null; }
  let options: string[] = [];
  if (/(^|\.)(youtube\.com|youtu\.be)$/i.test(url.hostname)) {
    const id = url.searchParams.get("v") || url.pathname.match(/^\/(?:shorts\/|embed\/|live\/)?([\w-]{11})(?:\/|$)/)?.[1];
    if (id) options = [...(url.pathname.startsWith("/shorts/") ? ["oardefault"] : []), "maxresdefault", "hqdefault"].map(n => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/${n}.jpg`);
  } else if (/(^|\.)instagram\.com$/i.test(url.hostname)) {
    return null; // Instagram blocks reading, and its picture links stop working after a while.
  } else {
    try { options = pageImages(await fetchPage(link), link); } catch { return null; }
  }
  for (const o of options) if (await isPicture(o)) return o;
  return null;
}

async function createPicture(recipe: RecipeForPicture, token: string | null) {
  if (!token) throw new UserError("AI pictures aren't connected on this website yet.");
  if (await overLimit("ai", AI_PICTURES_PER_DAY)) throw new UserError("Today's limit for AI pictures has been reached. Try again tomorrow.");
  const main = (recipe.ingredients || []).slice(0, 8).map(i => i.name).join(", ").slice(0, 300);
  const prompt = `Natural food photograph of the finished dish: ${recipe.title.slice(0, 150)}.${main ? ` Made with ${main}.` : ""} Served on simple tableware on a light neutral table, soft window daylight, shot at 45 degrees, realistic texture, no text, no people`;
  const res = await fetch("https://ai-gateway.vercel.sh/v1/images/generations", {
    method: "POST", signal: AbortSignal.timeout(55_000),
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ model: IMAGE_MODEL, prompt, n: 1, response_format: "b64_json" })
  });
  if (!res.ok) {
    console.error("AI picture error", res.status, (await res.text()).slice(0, 500));
    throw new UserError(res.status === 402 || res.status === 403 ? "The AI refused the request. The free monthly credit may be used up." : "The AI couldn't make a picture. Try again in a moment.");
  }
  const b64 = (await res.json()).data?.[0]?.b64_json;
  if (!b64) throw new UserError("The AI didn't return a picture. Try again in a moment.");
  return storePicture("ai", Buffer.from(b64, "base64"));
}

// Uses the photo from the recipe link, or makes one with AI if there isn't one.
export async function addPicture(recipe: RecipeForPicture, token: string | null, allowAi = true): Promise<Picture | null> {
  const fromLink = recipe.source_url ? await pictureFromLink(recipe.source_url) : null;
  if (!fromLink && !allowAi) return null;
  const picture: Picture = fromLink ? { image_url: fromLink, image_kind: "link" } : { image_url: await createPicture(recipe, token), image_kind: "ai" };
  const { error } = await supabase!.from("recipes").update(picture).eq("id", recipe.id).is("image_url", null);
  if (error) throw new Error(error.message);
  return picture;
}
