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

// Tap water isn't bought. Sparkling, coconut or rose water still is.
const WATER = /^(?:(?:hot|cold|warm|lukewarm|boiling|boiled|ice|iced|tap|room[- ]temperature|cool)\s+)*water(?:\s*[(,].*)?$/i;

// "Cornstarch for coulis" is bought as cornstarch. Plain white sugar is simply sugar.
function shopName(name: string) {
  const base = name.trim().replace(/\s+(?:for|to)\s+(?:the\s+|a\s+)?(?!whipping\b|baking\b)[a-z][\w\s-]*$/i, "").replace(/[\s,;]+$/, "") || name.trim();
  return /^(?:(?:white|granulated|white granulated)\s+)sugar$/i.test(base) ? "Sugar" : base;
}

// Lemon, lime and orange juice or zest are bought as whole fruit. One fruit gives both.
type Fruit = "lemon" | "lime" | "orange";
const FRUITS: Fruit[] = ["lemon", "lime", "orange"];
const JUICE_TBSP: Record<Fruit, number> = { lemon: 3, lime: 2, orange: 5 };
const ZEST_TSP: Record<Fruit, number> = { lemon: 2, lime: 1, orange: 4 };
const FRUIT_PART = /^(?:(?:fresh|freshly|squeezed|finely|grated|organic)\s+)*(lemon|lime|orange)(?:\s+or\s+(lemon|lime|orange))?\s+(juice|zest|peel|rind)(?:\s*[(,].*)?$/i;
const WHOLE_FRUIT = /^(?:(?:fresh|large|medium|small|whole|organic)\s+)*(lemon|lime|orange)s?(?:\s*[(,].*)?$/i;

function fruitCount(i: Ingredient): { fruit: Fruit; part: "whole" | "juice" | "zest"; n: number } | null {
  const name = shopName(i.name), quantity = (i.quantity || "").trim(), unit = (i.unit || "").trim().toLowerCase();
  const whole = name.match(WHOLE_FRUIT);
  if (whole) {
    const n = COUNTED.test(unit) ? plainNumber(quantity) : null;
    return n === null ? null : { fruit: whole[1].toLowerCase() as Fruit, part: "whole", n };
  }
  const m = name.match(FRUIT_PART);
  if (!m) return null;
  const options = [m[1], m[2]].filter(Boolean).map(f => f.toLowerCase());
  const fruit = FRUITS.find(f => options.includes(f))!;
  const part = m[3].toLowerCase() === "juice" ? "juice" : "zest";
  const n = plainNumber(quantity), [known, size] = readUnit(unit);
  if (n !== null) {
    if (known === "tbsp" || known === "tsp") {
      const tsp = n * (known === "tbsp" ? 3 : 1);
      return { fruit, part, n: tsp / (part === "juice" ? JUICE_TBSP[fruit] * 3 : ZEST_TSP[fruit]) };
    }
    if (part === "juice" && (known === "ml" || known === "cup")) return { fruit, part, n: n * size * (known === "cup" ? 240 : 1) / (JUICE_TBSP[fruit] * 15) };
    return COUNTED.test(unit) || FRUITS.some(f => unit === f || unit === `${f}s`) ? { fruit, part, n } : null;
  }
  // Wording such as "from half a lemon" or "of 2 lemons".
  const words = `${quantity} ${unit}`.trim().toLowerCase().match(/^(?:from |of |juice of |zest of )?(half an?|half|one|an?|two|three|[\d¼½¾⅓⅔/ ]+?)(?: of an?)? (?:large |small |medium )?(?:lemon|lime|orange)s?$/);
  if (words) {
    const w = words[1], value = w.startsWith("half") ? 0.5 : w === "two" ? 2 : w === "three" ? 3 : /^(one|an?)$/.test(w) ? 1 : plainNumber(w);
    if (value !== null) return { fruit, part, n: value };
  }
  // Zest without an amount still needs a fruit.
  return !quantity && !unit && part === "zest" ? { fruit, part, n: 1 } : null;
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
    if (eggCount(i) || fruitCount(i)) continue;
    const name = shopName(i.name);
    if (WATER.test(name)) continue;
    const key = nameKey(name);
    if (!key) continue;
    const item: Entry = items.get(key) || { name, totals: new Map(), other: [], unknown: false, from: [] };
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
  for (const fruit of FRUITS) {
    let total = 0; const parts = new Set<string>(), from: string[] = [];
    for (const r of recipes) {
      const counts = { whole: 0, juice: 0, zest: 0 };
      for (const i of r.ingredients || []) { const f = fruitCount(i); if (f?.fruit === fruit) { counts[f.part] += f.n * r.scale; if (f.part !== "whole") parts.add(f.part); } }
      const needed = counts.whole + Math.max(counts.juice, counts.zest);
      if (!needed) continue;
      total += needed;
      if (!from.includes(r.title)) from.push(r.title);
    }
    if (total) list.push({ key: `whole-${fruit}`, name: `${fruit.charAt(0).toUpperCase()}${fruit.slice(1)}s`, amount: `${Math.ceil(total - 0.01)}${parts.size ? ` (for ${[...parts].sort().join(" and ")})` : ""}`, from });
  }
  return list.sort((a, b) => a.name.localeCompare(b.name));
}
