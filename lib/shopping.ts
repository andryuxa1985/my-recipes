import { plainNumber, scaleAmount, toText } from "@/lib/amounts";

type Ingredient = { name: string; quantity: string; unit: string };
export type ListItem = { key: string; name: string; amount: string; from: string[] };

// Different spellings of the same unit, and how much of the base unit each one is.
const UNITS: [RegExp, string, number][] = [
  [/^(g|gr|grams?|grammes?)$/, "g", 1], [/^(kg|kilos?|kilograms?)$/, "g", 1000],
  [/^(ml|millilit(er|re)s?)$/, "ml", 1], [/^(l|lit(er|re)s?)$/, "ml", 1000],
  [/^(tsp|tsps|teaspoons?)$/, "tsp", 1], [/^(tbsp|tbsps|tablespoons?)$/, "tbsp", 1],
  [/^cups?$/, "cup", 1], [/^(oz|ounces?)$/, "oz", 1], [/^(lb|lbs|pounds?)$/, "lb", 1],
  [/^cloves?$/, "clove", 1], [/^heads?$/, "head", 1], [/^cans?$/, "can", 1], [/^bunch(es)?$/, "bunch", 1], [/^slices?$/, "slice", 1], [/^pinch(es)?$/, "pinch", 1]
];
const PLURAL: Record<string, string> = { cup: "cups", clove: "cloves", head: "heads", can: "cans", bunch: "bunches", slice: "slices", pinch: "pinches" };

function readUnit(unit: string): [string, number] {
  const u = unit.trim().toLowerCase().replace(/\.$/, "");
  if (/^number$/.test(u)) return ["", 1];
  const known = UNITS.find(([pattern]) => pattern.test(u));
  return known ? [known[1], known[2]] : [u, 1];
}

// "Eggs" and "egg" count as the same thing. Names that really differ, such as salt and sea salt, stay apart.
function nameKey(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ").replace(/(oes)$/, "o").replace(/ies$/, "y").replace(/([^s])s$/, "$1");
}

// Yolks and whites are bought as whole eggs. Within one recipe, the same egg gives both.
const EGG_WORDS = "(?:(?:extra[- ]large|large|medium|small|whole|fresh|free[- ]range|organic|chicken|room[- ]temperature)\\s+)*";
const EGG = new RegExp(`^${EGG_WORDS}eggs?(?:\\s*[(,].*)?$`, "i");
const YOLK = new RegExp(`^${EGG_WORDS}(?:egg\\s+)?yolks?(?:\\s*[(,].*)?$`, "i");
const WHITE = new RegExp(`^${EGG_WORDS}egg\\s+whites?(?:\\s*[(,].*)?$`, "i");
const COUNTED = /^(|number|pcs?|pieces?|large|medium|small|whole|eggs?|yolks?|whites?)$/i;

function eggCount(i: Ingredient) {
  const kind = EGG.test(i.name.trim()) ? "egg" : YOLK.test(i.name.trim()) ? "yolk" : WHITE.test(i.name.trim()) ? "white" : null;
  const n = kind && COUNTED.test((i.unit || "").trim()) ? plainNumber(i.quantity || "") : null;
  return kind && n !== null ? { kind, n } : null;
}

function show(total: number, unit: string) {
  if (unit === "g" && total >= 1000) return `${Math.round(total / 10) / 100} kg`;
  if (unit === "ml" && total >= 1000) return `${Math.round(total / 10) / 100} l`;
  return [toText(total), total > 1 ? PLURAL[unit] || unit : unit].filter(Boolean).join(" ");
}

export function combine(recipes: { title: string; scale: number; ingredients: Ingredient[] }[]): ListItem[] {
  type Entry = { name: string; totals: Map<string, number>; other: string[]; unknown: boolean; from: string[] };
  const items = new Map<string, Entry>();
  const eggs = { whole: 0, yolk: 0, white: 0, from: [] as string[] };
  for (const r of recipes) {
    const counts = { egg: 0, yolk: 0, white: 0 };
    for (const i of r.ingredients || []) { const e = eggCount(i); if (e) counts[e.kind as keyof typeof counts] += e.n * r.scale; }
    if (!counts.egg && !counts.yolk && !counts.white) continue;
    eggs.whole += counts.egg;
    if (counts.yolk >= counts.white) eggs.yolk += counts.yolk; else eggs.white += counts.white;
    if (!eggs.from.includes(r.title)) eggs.from.push(r.title);
  }
  for (const r of recipes) for (const i of r.ingredients || []) {
    if (eggCount(i)) continue;
    const key = nameKey(i.name);
    if (!key) continue;
    const item: Entry = items.get(key) || { name: i.name.trim(), totals: new Map(), other: [], unknown: false, from: [] };
    const quantity = (i.quantity || "").trim(), n = plainNumber(quantity), [unit, size] = readUnit(i.unit || "");
    if (n !== null) item.totals.set(unit, (item.totals.get(unit) || 0) + n * size * r.scale);
    else if (quantity) item.other.push([scaleAmount(quantity, r.scale), unit && i.unit.trim()].filter(Boolean).join(" ") + (r.scale !== 1 && !/\d|[¼½¾⅓⅔⅛⅜⅝⅞]/.test(quantity) ? ` × ${toText(r.scale)}` : ""));
    else if (unit) item.other.push(i.unit.trim());
    else item.unknown = true;
    if (!item.from.includes(r.title)) item.from.push(r.title);
    items.set(key, item);
  }
  const list: ListItem[] = [...items].map(([key, i]) => {
    const amounts = [...[...i.totals].map(([unit, total]) => show(total, unit)), ...i.other];
    if (amounts.length && i.unknown) amounts.push("some extra");
    return { key, name: i.name.charAt(0).toUpperCase() + i.name.slice(1), amount: amounts.join(" + "), from: i.from };
  });
  if (eggs.from.length) {
    const why = [eggs.yolk && `${toText(eggs.yolk)} for the yolks`, eggs.white && `${toText(eggs.white)} for the whites`].filter(Boolean).join(", ");
    list.push({ key: "whole-eggs", name: "Eggs", amount: `${Math.ceil(eggs.whole + eggs.yolk + eggs.white - 0.01)}${why ? ` (${why})` : ""}`, from: eggs.from });
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}
