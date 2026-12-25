"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import QRCode from "qrcode";
import { scaleAmount } from "@/lib/amounts";
import { combine } from "@/lib/shopping";
import { supabase } from "@/lib/supabase";

type Ingredient = { name: string; quantity: string; unit: string };
type Recipe = {
  id: string; title: string; source_url?: string | null; source_type: string; category: string; description?: string | null;
  prep_minutes?: number | null; cook_minutes?: number | null; servings?: number | null;
  ingredients: Ingredient[]; instructions: string[]; notes?: string | null; created_at?: string;
  needs_review?: boolean; image_url?: string | null; image_kind?: "link" | "ai" | "upload" | null;
};

type Planned = { id: string; scale: number };
const SAVED_LIST = "my-recipes-shopping-list";
const EMAIL = "recipes@aaminiourk.resend.app";
const CATEGORIES = ["Breakfast", "Lunch", "Dinner", "Soup", "Pasta", "Fish", "Chicken", "Baking", "Dessert", "Uncategorized"];
const blank = (): Partial<Recipe> => ({ title: "", source_url: "", source_type: "website", category: "Uncategorized", servings: null, ingredients: [{ name: "", quantity: "", unit: "" }], instructions: [""] });
const isLink = (u?: string | null): u is string => !!u && /^https?:\/\//i.test(u);
const time = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}`;
const totalTime = (r: Recipe) => (r.prep_minutes || 0) + (r.cook_minutes || 0);
const sourceName = (u: string) => { try { const h = new URL(u).hostname.replace(/^(www|m)\./, ""); return /youtu/.test(h) ? "YouTube" : /instagram/.test(h) ? "Instagram" : h; } catch { return "Original"; } };

function Photo({ recipe, finding, className }: { recipe: Pick<Recipe, "title" | "category" | "image_url">; finding?: boolean; className?: string }) {
  const [broken, setBroken] = useState("");
  const url = recipe.image_url;
  if (isLink(url) && broken !== url) return <img className={`photo ${className || ""}`} src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(url)} />;
  return <div className={`photo tile tile-${(recipe.category || "Uncategorized").toLowerCase()} ${className || ""}`}>{finding ? <span role="status">Adding a picture…</span> : <span aria-hidden="true">{recipe.title.trim().charAt(0).toUpperCase()}</span>}</div>;
}

export default function Home() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(!!supabase);
  const [view, setView] = useState<"list" | "recipe" | "form" | "shopping">("list");
  const [openId, setOpenId] = useState("");
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [form, setForm] = useState<Partial<Recipe>>(blank());
  const [message, setMessage] = useState("");
  const [finding, setFinding] = useState<string[]>([]);
  const selected = recipes.find(r => r.id === openId);
  const [planned, setPlanned] = useState<Planned[]>([]);
  const [have, setHave] = useState<string[]>([]);
  const [ready, setReady] = useState(false);

  // The shopping list is remembered on this device only.
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SAVED_LIST) || "{}");
      if (Array.isArray(saved.planned)) setPlanned(saved.planned.filter((p: Planned) => typeof p?.id === "string" && [0.5, 1, 2].includes(p.scale)));
      if (Array.isArray(saved.have)) setHave(saved.have.filter((k: unknown) => typeof k === "string"));
    } catch { /* start with an empty list */ }
    setReady(true);
  }, []);
  useEffect(() => { if (ready) try { localStorage.setItem(SAVED_LIST, JSON.stringify({ planned, have })); } catch { /* the list still works until the page closes */ } }, [planned, have, ready]);
  const plannedCount = planned.filter(p => recipes.some(r => r.id === p.id)).length;
  function plan(id: string, scale: number | null) { setPlanned(all => scale === null ? all.filter(p => p.id !== id) : all.some(p => p.id === id) ? all.map(p => p.id === id ? { id, scale } : p) : [...all, { id, scale }]); }

  useEffect(() => {
    (async () => {
      if (!supabase) { setMessage("The database isn't connected yet. Follow the setup steps in README.md."); return; }
      const { data, error } = await supabase.from("recipes").select("*").order("created_at", { ascending: false });
      if (error) setMessage(error.message); else setRecipes((data || []) as Recipe[]);
      setLoading(false);
    })();
  }, []);

  const tabs = useMemo(() => CATEGORIES.filter(c => recipes.some(r => r.category === c)), [recipes]);
  const visible = useMemo(() => {
    const words = search.trim().toLowerCase();
    return recipes.filter(r => (filter === "All" || r.category === filter) && `${r.title} ${r.category} ${r.ingredients?.map(i => i.name).join(" ")}`.toLowerCase().includes(words));
  }, [recipes, filter, search]);

  function go(next: "list" | "recipe" | "form" | "shopping", id = "") { setView(next); setOpenId(id); setMessage(""); window.scrollTo(0, 0); }
  function change(id: string, fields: Partial<Recipe>) { setRecipes(all => all.map(r => r.id === id ? { ...r, ...fields } : r)); }
  function startNew() { setForm(blank()); go("form"); }

  async function findPicture(id: string, replace = false) {
    setFinding(all => [...all, id]);
    try {
      const res = await fetch("/api/picture", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, replace }) });
      const out = await res.json();
      if (res.ok && out) change(id, out); else setMessage(out?.error || "The picture couldn't be added. Try again.");
    } catch { setMessage("The picture couldn't be added. Check your connection and try again."); }
    finally { setFinding(all => all.filter(x => x !== id)); }
  }

  async function save() {
    if (!supabase) { setMessage("The database isn't connected yet."); return; }
    const { id, created_at, ...fields } = form;
    const payload = {
      ...fields, needs_review: false, title: form.title?.trim() || "Untitled recipe", source_url: form.source_url?.trim() || null,
      ingredients: (form.ingredients || []).filter(i => i.name.trim()), instructions: (form.instructions || []).filter(s => s.trim())
    };
    const { data, error } = id ? await supabase.from("recipes").update(payload).eq("id", id).select().single() : await supabase.from("recipes").insert(payload).select().single();
    if (error) { setMessage(error.message); return; }
    const saved = data as Recipe;
    setRecipes(all => id ? all.map(r => r.id === id ? saved : r) : [saved, ...all]);
    go("recipe", saved.id);
    setMessage(id ? "Changes saved." : "Recipe saved.");
    if (!id && !saved.image_url) findPicture(saved.id);
  }

  async function remove(r: Recipe) {
    if (!supabase || !confirm(`Delete "${r.title}"? This can't be undone.`)) return;
    const { error } = await supabase.from("recipes").delete().eq("id", r.id);
    if (error) { setMessage(error.message); return; }
    setRecipes(all => all.filter(x => x.id !== r.id)); go("list");
  }

  async function markReviewed(r: Recipe) {
    if (!supabase) return;
    const { error } = await supabase.from("recipes").update({ needs_review: false }).eq("id", r.id);
    if (error) setMessage(error.message); else change(r.id, { needs_review: false });
  }

  if (view === "form") return <div className="page">
    <div className="bar"><button className="back" onClick={() => form.id ? go("recipe", form.id) : go("list")}><Arrow />Cancel</button></div>
    <h1>{form.id ? "Edit recipe" : "Add a recipe"}</h1>
    <RecipeForm form={form} setForm={setForm} onSave={save} />
    {message && <p className="message" role="status">{message}</p>}
  </div>;

  if (view === "shopping") return <div className="page">
    <div className="bar"><button className="back" onClick={() => go("list")}><Arrow />All recipes</button></div>
    <ShoppingList recipes={recipes} loading={loading} planned={planned} plan={plan} have={have} setHave={setHave} onClear={() => { setPlanned([]); setHave([]); }} />
  </div>;

  if (view === "recipe" && selected) return <div className="page">
    <div className="bar"><button className="back" onClick={() => go("list")}><Arrow />All recipes</button><button className="btn" onClick={() => { setForm({ ...selected }); go("form"); }}>Edit</button></div>
    {message && <p className="message" role="status">{message}</p>}
    <RecipeView key={selected.id} recipe={selected} finding={finding.includes(selected.id)} onReviewed={() => markReviewed(selected)} onPicture={replace => findPicture(selected.id, replace)} onDelete={() => remove(selected)} planned={planned.some(p => p.id === selected.id)} onPlan={scale => plan(selected.id, scale)} onOpenList={() => go("shopping")} />
  </div>;

  return <div className="page">
    <header className="top">
      <div className="brand">My Recipes</div>
      <label className="search"><svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><circle cx="8" cy="8" r="5.5" /><path d="M12.2 12.2 16 16" /></svg><input type="search" aria-label="Search recipes or ingredients" placeholder="Search recipes or ingredients" value={search} onChange={e => setSearch(e.target.value)} /></label>
      <button className="btn listbutton" onClick={() => go("shopping")}>Shopping list{plannedCount > 0 && ` (${plannedCount})`}</button>
      <button className="btn primary add" onClick={startNew}>Add recipe</button>
    </header>
    <div className="heading">
      <h1>{filter === "All" ? "All recipes" : filter}</h1>
      <p className="emailnote">Send a recipe link to <a href={`mailto:${EMAIL}`}>{EMAIL}</a> to add it here.</p>
    </div>
    {tabs.length > 0 && <nav className="tabs" aria-label="Categories">{["All", ...tabs].map(c => <button key={c} aria-pressed={filter === c} onClick={() => setFilter(c)}>{c}</button>)}</nav>}
    {message && <p className="message" role="status">{message}</p>}
    <main className="grid">{visible.map(r => <button className="card" key={r.id} onClick={() => go("recipe", r.id)}>
      <Photo recipe={r} finding={finding.includes(r.id)} />
      <span className="cardtitle">{r.title}{r.needs_review && <span className="review">Needs review</span>}</span>
      <span className="meta">{[r.category !== "Uncategorized" && r.category, totalTime(r) > 0 && time(totalTime(r))].filter(Boolean).join(", ")}</span>
    </button>)}</main>
    {loading ? <p className="empty" role="status">Loading your recipes…</p> : supabase && visible.length === 0 && <p className="empty">{recipes.length ? "No recipes match." : "No recipes here yet. Add your first recipe."}</p>}
  </div>;
}

function Arrow() { return <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M11 3 5 9l6 6" /></svg>; }

function RecipeView({ recipe: r, finding, onReviewed, onPicture, onDelete, planned, onPlan, onOpenList }: { recipe: Recipe; finding: boolean; onReviewed: () => void; onPicture: (replace: boolean) => void; onDelete: () => void; planned: boolean; onPlan: (scale: number | null) => void; onOpenList: () => void }) {
  const [scale, setScale] = useState(1);
  const [qr, setQr] = useState("");
  const [have, setHave] = useState<number[]>([]);
  const amount = (i: Ingredient) => [scaleAmount(i.quantity || "", scale), /^number$/i.test(i.unit || "") ? "" : i.unit].filter(Boolean).join(" ");
  const needed = (r.ingredients || []).filter((_, n) => !have.includes(n));

  const facts: [string, React.ReactNode][] = [];
  if (r.prep_minutes) facts.push(["Prep time", time(r.prep_minutes)]);
  if (r.cook_minutes) facts.push(["Cook time", time(r.cook_minutes)]);
  if (r.servings) facts.push(["Servings", scaleAmount(String(r.servings), scale)]);
  if (r.category !== "Uncategorized") facts.push(["Category", r.category]);
  if (isLink(r.source_url)) facts.push(["Source", <a key="s" href={r.source_url} target="_blank" rel="noreferrer">{sourceName(r.source_url)}</a>]);
  async function toggleQr() { if (qr) setQr(""); else if (r.source_url) try { setQr(await QRCode.toDataURL(r.source_url, { width: 320, margin: 1 })); } catch { setQr(""); } }

  return <article>
    {r.needs_review && <div className="notice"><span>This recipe was added by email. Check the amounts and steps against the original.</span><button className="btn" onClick={onReviewed}>Mark as reviewed</button></div>}
    <div className="hero">
      <div>
        <h1>{r.title}</h1>
        {r.description && <p className="description">{r.description}</p>}
        {facts.length > 0 && <dl className="facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>}
      </div>
      <figure>
        <Photo recipe={r} finding={finding} className="large" />
        {r.image_url && r.image_kind === "ai" && <figcaption>AI-made picture. Your dish may look different.</figcaption>}
        {r.image_url && r.image_kind !== "upload" && <button className="textbutton" disabled={finding} onClick={() => onPicture(true)}>{finding ? "Creating a picture…" : r.image_kind === "ai" ? "Try another AI picture" : "Create an AI picture"}</button>}
        {!r.image_url && !finding && <figcaption><button className="btn" onClick={() => onPicture(false)}>Add a picture</button></figcaption>}
      </figure>
    </div>
    <div className="columns">
      <section className="ingredients">
        <div className="sectionhead"><h2>Ingredients</h2><div className="scale" role="group" aria-label="Recipe amount">{SCALES.map(([v, label]) => <button key={v} aria-pressed={scale === v} onClick={() => setScale(v)}>{label}</button>)}</div></div>
        {scale !== 1 && <p className="hint">Only this list changes. Amounts written in the steps, cooking times and pan sizes are still for the original recipe.</p>}
        <ul>{r.ingredients?.map((i, n) => <li key={n}><label><input type="checkbox" checked={have.includes(n)} onChange={() => setHave(all => all.includes(n) ? all.filter(x => x !== n) : [...all, n])} /><span>{i.name}</span><b>{amount(i)}</b></label></li>)}</ul>
        {!!r.ingredients?.length && <div className="shopping">
          <h3>Shopping list</h3>
          <p className="hint">{needed.length ? "Tick what you already have. Only the rest goes on the list." : "Everything is ticked, so there's nothing to buy."}</p>
          <SendList title={r.title} lines={combine([{ title: r.title, scale, ingredients: needed }]).map(i => [i.name, i.amount].filter(Boolean).join(", "))} />
          <p className="hint">Cooking more than one recipe?</p>
          <div className="actions"><button className="btn" onClick={() => onPlan(planned ? null : scale)}>{planned ? "Remove from combined list" : "Add to combined list"}</button>{planned && <button className="btn" onClick={onOpenList}>Open combined list</button>}</div>
        </div>}
      </section>
      <section className="steps">
        <h2>Steps</h2>
        <ol>{r.instructions?.map((s, n) => <li key={n}><span className="n">{n + 1}</span><span>{s}</span></li>)}</ol>
        {r.notes && <div className="notes"><h3>Notes</h3><p>{r.notes}</p></div>}
      </section>
    </div>
    <footer className="foot">
      {isLink(r.source_url) ? <a href={r.source_url} target="_blank" rel="noreferrer">Open the original recipe</a> : <span />}
      <div className="actions">{isLink(r.source_url) && <button className="btn qrbutton" aria-expanded={!!qr} onClick={toggleQr}>{qr ? "Hide QR code" : "Show QR code"}</button>}<button className="btn danger" onClick={onDelete}>Delete recipe</button></div>
      {qr && <img className="qr" src={qr} alt="QR code for the original recipe" />}
    </footer>
  </article>;
}

// One ingredient per line, so Notes and Keep can turn the list into checkboxes.
function SendList({ title, lines }: { title: string; lines: string[] }) {
  const [note, setNote] = useState("");
  const canShare = typeof navigator !== "undefined" && "share" in navigator;
  const heading = `Shopping list: ${title}`;
  const text = [heading, ...lines].join("\n");
  async function send(share: boolean) {
    setNote("");
    if (share) {
      try { await navigator.share({ title: heading, text }); return; }
      catch (e) { if (e instanceof Error && e.name === "AbortError") return; }
    }
    try { await navigator.clipboard.writeText(text); setNote("List copied. Paste it into Notes, Keep or any other app."); }
    catch { setNote("The list couldn't be copied in this browser."); }
  }
  return <>
    <div className="actions">{canShare && <button className="btn primary" disabled={!lines.length} onClick={() => send(true)}>Send to Notes or Keep</button>}<button className="btn" disabled={!lines.length} onClick={() => send(false)}>Copy list</button></div>
    {note && <p className="hint" role="status">{note}</p>}
  </>;
}

const SCALES: [number, string][] = [[0.5, "½×"], [1, "1×"], [2, "2×"]];

function ShoppingList({ recipes, loading, planned, plan, have, setHave, onClear }: { recipes: Recipe[]; loading: boolean; planned: Planned[]; plan: (id: string, scale: number | null) => void; have: string[]; setHave: React.Dispatch<React.SetStateAction<string[]>>; onClear: () => void }) {
  const chosen = planned.flatMap(p => { const r = recipes.find(x => x.id === p.id); return r ? [{ title: r.title, scale: p.scale, ingredients: r.ingredients }] : []; });
  const items = combine(chosen);
  const needed = items.filter(i => !have.includes(i.key));
  return <>
    <h1>Shopping list</h1>
    <div className="columns">
      <section className="ingredients">
        <h2>Recipes</h2>
        <p className="hint">Tick what you plan to cook.</p>
        {loading && <p role="status">Loading your recipes…</p>}
        <ul className="choose">{recipes.map(r => {
          const p = planned.find(x => x.id === r.id);
          return <li key={r.id}><label><input type="checkbox" checked={!!p} onChange={() => plan(r.id, p ? null : 1)} /><span>{r.title}</span></label>
            {p && <div className="scale" role="group" aria-label={`Amount for ${r.title}`}>{SCALES.map(([v, label]) => <button key={v} aria-pressed={p.scale === v} onClick={() => plan(r.id, v)}>{label}</button>)}</div>}</li>;
        })}</ul>
      </section>
      <section className="ingredients">
        <h2>To buy</h2>
        {!items.length ? <p className="hint">{chosen.length ? "The recipes you ticked have no ingredients saved." : "Your combined list appears here."}</p> : <>
          <p className="hint">Tick what you already have. Only the rest is sent.</p>
          <ul>{items.map(i => <li key={i.key}><label><input type="checkbox" checked={have.includes(i.key)} onChange={() => setHave(all => all.includes(i.key) ? all.filter(k => k !== i.key) : [...all, i.key])} /><span>{i.name}{i.from.length > 1 && <small>{i.from.join(", ")}</small>}</span><b>{i.amount}</b></label></li>)}</ul>
          <div className="shopping"><SendList title={chosen.map(c => c.title).join(", ")} lines={needed.map(i => [i.name, i.amount].filter(Boolean).join(", "))} />
            <button className="textbutton" onClick={onClear}>Clear and start over</button></div>
        </>}
      </section>
    </div>
  </>;
}

async function shrink(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image(); img.src = url; await img.decode();
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas"); canvas.width = Math.round(img.naturalWidth * k); canvas.height = Math.round(img.naturalHeight * k);
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    return await new Promise((ok, no) => canvas.toBlob(b => b ? ok(b) : no(new Error("empty")), "image/jpeg", 0.85));
  } finally { URL.revokeObjectURL(url); }
}

function RecipeForm({ form, setForm, onSave }: { form: Partial<Recipe>; setForm: React.Dispatch<React.SetStateAction<Partial<Recipe>>>; onSave: () => Promise<void> }) {
  const [paste, setPaste] = useState(""), [importing, setImporting] = useState(false), [importNote, setImportNote] = useState("");
  const [busy, setBusy] = useState(false), [uploading, setUploading] = useState(false), [photoNote, setPhotoNote] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const [unread] = useState(!form.ingredients?.some(i => i.name.trim()));
  const set = (fields: Partial<Recipe>) => setForm(f => ({ ...f, ...fields }));
  const ingredients = form.ingredients?.length ? form.ingredients : [{ name: "", quantity: "", unit: "" }];
  const steps = form.instructions?.length ? form.instructions : [""];
  const setIngredient = (n: number, fields: Partial<Ingredient>) => set({ ingredients: ingredients.map((x, i) => i === n ? { ...x, ...fields } : x) });
  const minutes = (v: string) => v === "" ? null : Math.max(0, Math.round(Number(v)));

  async function importRecipe() {
    setImporting(true); setImportNote("");
    try {
      const res = await fetch("/api/extract", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ url: form.source_url || "", text: paste }) });
      const out = await res.json();
      if (!res.ok) { setImportNote(out.error || "The import didn't work. Try again."); return; }
      const r = out.recipe as Partial<Recipe>;
      setForm(f => ({ ...f, ...r, title: r.title || f.title }));
      setImportNote("Filled in below. AI can make mistakes, so check the amounts and steps before you save.");
    } catch { setImportNote("The import didn't work. Check your connection and try again."); }
    finally { setImporting(false); }
  }

  async function choosePhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const chosen = e.target.files?.[0]; e.target.value = "";
    if (!chosen) return;
    setUploading(true); setPhotoNote("");
    try {
      let photo: Blob;
      try { photo = await shrink(chosen); } catch { setPhotoNote("This browser can't open that photo. Try a JPG or PNG."); return; }
      const res = await fetch("/api/upload", { method: "POST", headers: { "content-type": "image/jpeg" }, body: photo });
      const out = await res.json();
      if (res.ok) set(out); else setPhotoNote(out.error || "The photo couldn't be saved. Try again.");
    } catch { setPhotoNote("The photo couldn't be saved. Check your connection and try again."); }
    finally { setUploading(false); }
  }

  return <form className="form" onSubmit={async e => { e.preventDefault(); setBusy(true); await onSave(); setBusy(false); }}>
    <label>Recipe link (optional)<input type="url" placeholder="https://…" value={form.source_url || ""} onChange={e => { const u = e.target.value; set({ source_url: u, source_type: /youtu\.be|youtube\.com/i.test(u) ? "youtube" : /instagram\.com/i.test(u) ? "instagram" : "website" }); }} /></label>
    {(!form.id || unread) && <div className="import">
      <label>Or paste the recipe text or caption<textarea rows={3} placeholder="Useful for Instagram and sites that block the app" value={paste} onChange={e => setPaste(e.target.value)} /></label>
      <button type="button" className="btn primary" disabled={importing || (!paste.trim() && !form.source_url)} onClick={importRecipe}>{importing ? (/youtu/i.test(form.source_url || "") && !paste.trim() ? "Watching the video…" : "Reading the recipe…") : "Fill in with AI"}</button>
      {importNote && <p role="status">{importNote}</p>}
    </div>}
    <label>Recipe name<input placeholder="e.g. Lemon chicken" value={form.title || ""} onChange={e => set({ title: e.target.value })} /></label>
    <div className="photofield">
      {isLink(form.image_url) && <Photo recipe={{ title: form.title || "", category: form.category || "", image_url: form.image_url }} />}
      <div>
        <div className="label">Picture</div>
        <p className="hint">{form.image_url ? "You can replace this with your own photo." : form.id ? "This recipe has no picture yet." : "Leave this empty and a picture is added after you save."}</p>
        <div className="actions"><button type="button" className="btn" disabled={uploading} onClick={() => file.current?.click()}>{uploading ? "Adding photo…" : "Choose a photo"}</button>{form.image_url && <button type="button" className="btn" onClick={() => set({ image_url: null, image_kind: null })}>Remove picture</button>}</div>
        <input ref={file} type="file" accept="image/*" hidden onChange={choosePhoto} />
        {photoNote && <p role="status">{photoNote}</p>}
      </div>
    </div>
    <div className="fields">
      <label>Category<select value={form.category} onChange={e => set({ category: e.target.value })}>{CATEGORIES.map(c => <option key={c}>{c}</option>)}</select></label>
      <label>Servings<input type="number" min="1" step="any" value={form.servings ?? ""} onChange={e => set({ servings: Number(e.target.value) || null })} /></label>
      <label>Prep minutes<input type="number" min="0" value={form.prep_minutes ?? ""} onChange={e => set({ prep_minutes: minutes(e.target.value) })} /></label>
      <label>Cook minutes<input type="number" min="0" value={form.cook_minutes ?? ""} onChange={e => set({ cook_minutes: minutes(e.target.value) })} /></label>
    </div>
    <h2>Ingredients</h2>
    {ingredients.map((i, n) => <div className="ingredientrow" key={n}><input aria-label={`Ingredient ${n + 1}`} placeholder="Ingredient" value={i.name} onChange={e => setIngredient(n, { name: e.target.value })} /><input aria-label={`Quantity ${n + 1}`} placeholder="Qty" value={i.quantity} onChange={e => setIngredient(n, { quantity: e.target.value })} /><input aria-label={`Unit ${n + 1}`} placeholder="Unit" value={i.unit} onChange={e => setIngredient(n, { unit: e.target.value })} /></div>)}
    <button type="button" className="btn" onClick={() => set({ ingredients: [...ingredients, { name: "", quantity: "", unit: "" }] })}>Add ingredient</button>
    <h2>Steps</h2>
    {steps.map((s, n) => <textarea key={n} aria-label={`Step ${n + 1}`} rows={Math.max(2, Math.ceil(s.length / 70))} placeholder={`Step ${n + 1}`} value={s} onChange={e => set({ instructions: steps.map((x, i) => i === n ? e.target.value : x) })} />)}
    <button type="button" className="btn" onClick={() => set({ instructions: [...steps, ""] })}>Add step</button>
    <label>Notes<textarea rows={3} value={form.notes || ""} onChange={e => set({ notes: e.target.value })} /></label>
    <button className="btn primary" disabled={busy || uploading || importing}>{busy ? "Saving…" : form.id ? "Save changes" : "Save recipe"}</button>
  </form>;
}
