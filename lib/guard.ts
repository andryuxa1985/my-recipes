// Light protection for a site without a login. The counts reset whenever the server restarts.
const hits = new Map<string, number[]>();

export function sameSite(req: Request) {
  const origin = req.headers.get("origin");
  try { return !!origin && new URL(origin).host === req.headers.get("host"); } catch { return false; }
}

export function tooMany(req: Request, what: string, perHour: number) {
  const key = `${what}:${req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown"}`;
  const now = Date.now();
  const recent = (hits.get(key) || []).filter(t => now - t < 3_600_000);
  recent.push(now);
  if (hits.size > 5000) hits.clear();
  hits.set(key, recent);
  return recent.length > perHour;
}
