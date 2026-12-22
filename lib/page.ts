import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { loadSession, SESSION_COOKIE, type AuthContext } from "./security/session.ts";
import { LANGS, type Lang } from "./i18n/config.ts";
import { t as tr, type MsgKey } from "./i18n/messages.ts";
import type { SessionGate } from "./security/session-state.ts";
import { hasAnyScope } from "./rbac/permissions.ts";

export async function getLang(): Promise<Lang> {
  const c = (await cookies()).get("lang")?.value as Lang | undefined;
  return c && (LANGS as readonly string[]).includes(c) ? c : "en";
}
export const getNonce = async () => (await headers()).get("x-nonce") ?? undefined;
export const getAuth = async (): Promise<AuthContext | null> => loadSession((await cookies()).get(SESSION_COOKIE)?.value);

const GATE_PATH: Record<SessionGate, string> = { ok: "/owner", password_change: "/security/password", mfa_enroll: "/security/enroll", mfa_verify: "/mfa" };
export const pathForGate = (g: SessionGate, isGlobal: boolean, canOrg = false) => (g === "ok" ? (isGlobal ? "/owner" : canOrg ? "/org" : "/home") : GATE_PATH[g]);
export const isOwnerCtx = (ctx: AuthContext) => ctx.scope.isGlobal && ctx.grants.some((g) => g.role === "OWNER");
export const canUseStudio = (ctx: AuthContext) =>
  hasAnyScope(ctx.grants, "content:write") || hasAnyScope(ctx.grants, "content:review") || hasAnyScope(ctx.grants, "content:publish") || ctx.grants.some((g) => g.role === "TRAINING_MANAGER");
export const canUseAnalytics = (ctx: AuthContext) => hasAnyScope(ctx.grants, "analytics:read");
export const canUseOrg = (ctx: AuthContext) => hasAnyScope(ctx.grants, "restaurant:manage") || hasAnyScope(ctx.grants, "analytics:read");

/** Server-side page guard: wrong or incomplete session => redirect. UI hiding is NOT the security boundary; every API re-checks. */
export async function requirePage(gate: SessionGate | "owner" | "org" | "studio" | "learn"): Promise<{ ctx: AuthContext; lang: Lang; t: (k: MsgKey) => string }> {
  const [ctx, lang] = await Promise.all([getAuth(), getLang()]);
  if (!ctx) redirect("/login");
  const want: SessionGate = gate === "owner" || gate === "org" || gate === "studio" || gate === "learn" ? "ok" : gate;
  if (ctx.gate !== want) redirect(pathForGate(ctx.gate, isOwnerCtx(ctx), canUseOrg(ctx)));
  if (gate === "owner" && !isOwnerCtx(ctx)) redirect(canUseOrg(ctx) ? "/org" : "/home");
  if (gate === "org" && !canUseOrg(ctx)) redirect("/home");
  if (gate === "studio" && !canUseStudio(ctx)) redirect("/learn");
  return { ctx, lang, t: (k) => tr(lang, k) };
}
