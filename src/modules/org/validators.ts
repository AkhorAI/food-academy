// Pure validation helpers (no dependencies) — reused by zod schemas and unit-tested directly.
export const RESTAURANT_CODE_RE = /^[A-Z]{2}-[A-Z0-9]{2,12}$/;

export const normalizeName = (s: string): string => s.normalize("NFC").replace(/\s+/g, " ").trim();

export function isValidName(s: string): boolean {
  const n = normalizeName(s);
  return n.length >= 2 && n.length <= 80 && !/[<>]/.test(n) && !/[\u0000-\u001f]/.test(n);
}

/** Restaurant codes are globally unique and must start with their country's ISO code: "UZ-TAS01". */
export function isValidRestaurantCode(code: string, countryCode: string): boolean {
  return RESTAURANT_CODE_RE.test(code) && code.startsWith(`${countryCode}-`);
}

export function isValidTimezone(tz: string): boolean {
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; }
}

export function validOpenDate(d: Date, now = new Date()): boolean {
  const y = d.getUTCFullYear();
  return !Number.isNaN(d.getTime()) && y >= 2015 && d.getTime() <= now.getTime() + 2 * 365 * 24 * 3600_000;
}

/** Hire / effective dates: not before 2015, at most 30 days in the future. */
export function validHireDate(d: Date, now = new Date()): boolean {
  return !Number.isNaN(d.getTime()) && d.getUTCFullYear() >= 2015 && d.getTime() <= now.getTime() + 30 * 24 * 3600_000;
}
export const USERNAME_RE = /^[a-z0-9][a-z0-9._-]{2,39}$/;
export const normalizeUsername = (e: string): string => e.trim().toLowerCase();
export const isValidUsername = (e: string): boolean => USERNAME_RE.test(e);
export const isValidPhone = (p: string): boolean => /^\+?[0-9 ()-]{6,20}$/.test(p.trim());
