// Cleans and checks database URLs that were pasted into hosting dashboards (Vercel, Neon).
// Prisma error P1013 ("The scheme is not recognized in database URL") means the value does not start with
// postgresql:// or postgres:// — usually because it is empty, was pasted with quotes, "psql '...'", or "NAME=...".

export interface DbUrlResult { ok: boolean; url: string; error?: string }

export function cleanDbUrl(raw: string | undefined | null): DbUrlResult {
  let v = (raw ?? "").trim();
  if (!v) return { ok: false, url: "", error: "is empty or not set" };
  v = v.replace(/^(psql|export)\s+/i, "").replace(/^[A-Za-z_][A-Za-z0-9_]*=/, "").trim();
  v = v.replace(/;$/, "").trim();
  if ((v.startsWith("'") && v.endsWith("'")) || (v.startsWith('"') && v.endsWith('"'))) v = v.slice(1, -1).trim();
  if (!/^postgres(ql)?:\/\//i.test(v)) return { ok: false, url: v, error: "must start with postgresql:// (or postgres://)" };
  try { if (!new URL(v).hostname) throw new Error("no host"); } catch { return { ok: false, url: v, error: "is not a valid URL (special characters in the password must be URL-encoded)" }; }
  return { ok: true, url: v };
}

/** Neon pooled hosts ("-pooler") run PgBouncer: Prisma needs pgbouncer=true there. */
export function withPoolerFlag(url: string): string {
  const u = new URL(url);
  if (u.hostname.includes("-pooler") && !u.searchParams.has("pgbouncer")) u.searchParams.set("pgbouncer", "true");
  return u.toString();
}

/** URL the running app uses: the restricted role (APP_DATABASE_URL) first, DATABASE_URL as a fallback. */
export function runtimeDbUrl(env: Record<string, string | undefined> = process.env): string {
  const which = env.APP_DATABASE_URL?.trim() ? "APP_DATABASE_URL" : "DATABASE_URL";
  const r = cleanDbUrl(env[which]);
  if (!r.ok) throw new Error(`${which} ${r.error}. Expected: postgresql://USER:PASSWORD@HOST/DBNAME?sslmode=require`);
  return withPoolerFlag(r.url);
}
