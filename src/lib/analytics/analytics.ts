/** Pure rules for analytics. Nothing here estimates or invents numbers: no data → null. */

/** Percentage rounded to 1 decimal; null when there is nothing to divide by (never a fake 0 % or 100 %). */
export const pct = (num: number, den: number): number | null => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

/** Minimum people / records before a figure is allowed to be ranked (small samples mislead). */
export const MIN_SAMPLE = 3;

/**
 * Competition ranking (1,2,2,4). Rows with a null value or a sample below `minN` get rank null.
 * Ties share a rank.
 */
export function rankRows<T>(rows: T[], value: (r: T) => number | null, sample: (r: T) => number, minN = MIN_SAMPLE, higherBetter = true): (number | null)[] {
  const ok = rows.map((r, i) => ({ i, v: value(r), n: sample(r) })).filter((x) => x.v !== null && x.n >= minN) as { i: number; v: number; n: number }[];
  ok.sort((a, b) => (higherBetter ? b.v - a.v : a.v - b.v));
  const out: (number | null)[] = rows.map(() => null);
  ok.forEach((x, k) => { out[x.i] = k > 0 && ok[k - 1].v === x.v ? out[ok[k - 1].i] : k + 1; });
  return out;
}

export type CertState = "VALID" | "EXPIRING" | "EXPIRED" | "REVOKED";
export function certState(c: { expiresAt: Date | null; revokedAt: Date | null }, now: Date, warnDays = 30): CertState {
  if (c.revokedAt) return "REVOKED";
  if (!c.expiresAt) return "VALID";
  if (c.expiresAt <= now) return "EXPIRED";
  return c.expiresAt.getTime() - now.getTime() <= warnDays * 86400000 ? "EXPIRING" : "VALID";
}

/** Spreadsheet-injection safe CSV cell: a leading = + - @ TAB CR is neutralised, quotes are doubled. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (header: string[], rows: unknown[][]) => [header, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";

/** ISO-ish week bucket, used so a reminder is sent at most once per week per item. */
export function weekKey(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return `${t.getUTCFullYear()}-W${String(Math.ceil(((t.getTime() - y0.getTime()) / 86400000 + 1) / 7)).padStart(2, "0")}`;
}
