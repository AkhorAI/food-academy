import { prisma } from "../db.ts";
import { getEnv, isProd } from "../env.ts";
import { newToken, sha256Hex } from "./tokens.ts";
import { csrfTokenFor } from "./csrf.ts";
import { mfaRequiredFor, sessionAlive, sessionGate, SESSION_ABSOLUTE_MS, type SessionGate } from "./session-state.ts";
import { scopeFromGrants, type ScopeCtx } from "../rbac/scope.ts";
import type { Grant, Role, ScopeType } from "../rbac/permissions.ts";
import type { User, Session } from "@prisma/client";

export const SESSION_COOKIE = isProd() ? "__Host-mt_session" : "mt_session";
export const cookieOptions = () => ({
  httpOnly: true, secure: isProd(), sameSite: "lax" as const, path: "/", maxAge: SESSION_ABSOLUTE_MS / 1000,
});

export interface AuthContext {
  session: Session;
  user: User;
  grants: Grant[];
  scope: ScopeCtx;
  gate: SessionGate;
  csrf: string;
}

export interface ClientMeta { ip?: string | null; userAgent?: string | null }

/** Creates a session. The raw token only ever exists in the HttpOnly cookie; the DB keeps its SHA-256. */
export async function issueSession(userId: string, meta: ClientMeta, mfaVerified: boolean): Promise<{ token: string; session: Session }> {
  const token = newToken();
  const session = await prisma.session.create({
    data: { userId, tokenHash: sha256Hex(token), ip: meta.ip ?? null, userAgent: meta.userAgent?.slice(0, 300) ?? null, mfaVerified, expiresAt: new Date(Date.now() + SESSION_ABSOLUTE_MS) },
  });
  return { token, session };
}

export async function loadGrants(userId: string): Promise<Grant[]> {
  const rows = await prisma.$queryRaw<{ role: Role; scope_type: ScopeType; country_id: string | null; region_id: string | null; restaurant_id: string | null }[]>`
    SELECT * FROM auth_grants_for_user(${userId})`;
  return rows.map((r) => ({ role: r.role, scopeType: r.scope_type, countryId: r.country_id, regionId: r.region_id, restaurantId: r.restaurant_id }));
}

export async function loadSession(token: string | undefined): Promise<AuthContext | null> {
  if (!token) return null;
  const session = await prisma.session.findUnique({ where: { tokenHash: sha256Hex(token) }, include: { user: true } });
  if (!session) return null;
  const { user, ...s } = session;
  if (user.status !== "ACTIVE" || user.archivedAt) return null;
  const grants = await loadGrants(user.id);
  const scope = scopeFromGrants(grants);
  const gate = sessionGate({
    mustChangePassword: user.mustChangePassword, twoFactorEnabled: user.twoFactorEnabled, mfaVerified: s.mfaVerified,
    mfaRequired: mfaRequiredFor(grants.map((g) => g.role), scope.isGlobal),
  });
  const now = Date.now();
  if (!sessionAlive(s, now, gate)) return null;
  if (now - s.lastSeenAt.getTime() > 60_000) await prisma.session.update({ where: { id: s.id }, data: { lastSeenAt: new Date(now) } });
  return { session: s, user, grants, scope, gate, csrf: csrfTokenFor(s.id, getEnv().APP_SECRET) };
}

export const revokeSession = (id: string) => prisma.session.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
export const revokeAllSessions = (userId: string, exceptId?: string) =>
  prisma.session.updateMany({ where: { userId, revokedAt: null, ...(exceptId ? { id: { not: exceptId } } : {}) }, data: { revokedAt: new Date() } });
