const FRACTIONS: Record<string, number> = { "¼": 1 / 4, "½": 1 / 2, "¾": 3 / 4, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 1 / 8, "⅜": 3 / 8, "⅝": 5 / 8, "⅞": 7 / 8 };
const NUMBER = /\d+\s+\d+\/\d+|\d+\s*[¼½¾⅓⅔⅛⅜⅝⅞]|\d+\/\d+|\d+(?:[.,]\d+)*|[¼½¾⅓⅔⅛⅜⅝⅞]/g;

function toNumber(s: string) {
  const symbol = s.match(/[¼½¾⅓⅔⅛⅜⅝⅞]/)?.[0];
  if (symbol) return (parseInt(s, 10) || 0) + FRACTIONS[symbol];
  if (s.includes("/")) {
    const [a, b] = s.split("/");
    const parts = a.trim().split(/\s+/).map(Number);
    const top = parts.pop() || 0;
    return (parts[0] || 0) + top / (Number(b) || 1);
  }
  return Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) ? s.replace(/,/g, "") : s.replace(",", "."));
}

function toText(n: number) {
  if (n >= 20) return String(Math.round(n));
  const whole = Math.floor(n + 0.01), rest = n - whole;
  if (Math.abs(rest) < 0.02) return String(whole);
  const near = Object.entries(FRACTIONS).find(([, v]) => Math.abs(v - rest) < 0.02);
  return near ? `${whole || ""}${near[0]}` : String(Math.round(n * 100) / 100);
}

// "1½" doubled is "3", "200-300" halved is "100-150". Words are left as they are.
export function scaleAmount(quantity: string, by: number) {
  return by === 1 ? quantity : quantity.replace(NUMBER, m => toText(toNumber(m) * by));
}
