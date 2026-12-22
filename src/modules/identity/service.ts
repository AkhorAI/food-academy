import { prisma } from "../../lib/db.ts";
import { audit } from "../../lib/audit.ts";
import { AppError } from "../../lib/errors.ts";
import { getEnv } from "../../lib/env.ts";
import { dummyVerify, hashPassword, verifyPassword } from "../../lib/security/password.ts";
import { validatePassword } from "../../lib/security/password-policy.ts";
import { issueSession, loadGrants, revokeAllSessions, revokeSession, type AuthContext, type ClientMeta } from "../../lib/security/session.ts";
import { generateSecret, otpauthUri, verifyTotp } from "../../lib/security/totp.ts";
import { decrypt, encrypt, keyFromBase64 } from "../../lib/security/crypto.ts";
import { newRecoveryCode, normalizeRecoveryCode, sha256Hex } from "../../lib/security/tokens.ts";
import { scopeFromGrants } from "../../lib/rbac/scope.ts";
import { mfaRequiredFor, sessionGate } from "../../lib/security/session-state.ts";
import { getControlState } from "../platform/freeze.ts";
import { MemoryRateLimiter, type RateLimiter } from "../../lib/security/rate-limit.ts";

let limiter: RateLimiter = new MemoryRateLimiter();
/** Wired to Redis in src/lib/limiter.ts for multi-instance production. */
export const setRateLimiter = (l: RateLimiter) => { limiter = l; };

const MAX_FAILS = 5;
const LOCK_MS = 15 * 60_000;

async function limit(key: string, max: number, windowSec: number) {
  const r = await limiter.hit(key, max, windowSec);
  if (!r.allowed) throw new AppError("rate_limited", 429, { retryAfterSec: r.retryAfterSec });
}

export type NextStep = "ok" | "mfa_verify" | "mfa_enroll" | "password_change";

export async function login(input: { username: string; password: string }, meta: ClientMeta): Promise<{ token: string; next: NextStep }> {
  const username = input.username.trim().toLowerCase();
  const ip = meta.ip ?? "unknown";
  await limit(`login:ip:${ip}`, 30, 600);
  await limit(`login:username:${username}`, 10, 900);

  const user = await prisma.user.findUnique({ where: { username } });
  const now = new Date();
  const locked = !!user?.lockedUntil && user.lockedUntil > now;
  let ok = false;
  if (user && user.status === "ACTIVE" && !user.archivedAt && !locked) ok = await verifyPassword(user.passwordHash, input.password);
  else await dummyVerify(input.password);

  await prisma.loginAttempt.create({ data: { username, ip, success: ok } });
  if (!ok) {
    if (user && !locked) {
      const fails = user.failedLogins + 1;
      const lock = fails >= MAX_FAILS;
      await prisma.user.update({ where: { id: user.id }, data: { failedLogins: lock ? 0 : fails, lockedUntil: lock ? new Date(Date.now() + LOCK_MS) : user.lockedUntil } });
      if (lock) await audit(prisma, { actorId: user.id, action: "auth.account_locked", entityType: "User", entityId: user.id, ip, userAgent: meta.userAgent });
    }
    throw new AppError("invalid_credentials", 401); // identical for unknown e-mail, wrong password, locked, suspended
  }

  const u = user!;
  const grants = await loadGrants(u.id);
  const scope = scopeFromGrants(grants);
  const control = await getControlState(true);
  if ((control.globalFreeze || control.killSwitch) && !scope.isGlobal) throw new AppError("service_frozen", 503);

  await prisma.user.update({ where: { id: u.id }, data: { failedLogins: 0, lockedUntil: null } });
  const { token, session } = await issueSession(u.id, meta, false);
  await audit(prisma, { actorId: u.id, action: "auth.login", entityType: "Session", entityId: session.id, ip, userAgent: meta.userAgent });

  const gate = sessionGate({ mustChangePassword: u.mustChangePassword, twoFactorEnabled: u.twoFactorEnabled, mfaVerified: false, mfaRequired: mfaRequiredFor(grants.map((g) => g.role), scope.isGlobal) });
  return { token, next: gate };
}

const key = () => keyFromBase64(getEnv().TOTP_ENCRYPTION_KEY);

/** Replaces the pre-MFA session with a fresh MFA-verified one (prevents session fixation). */
async function promote(ctx: AuthContext, meta: ClientMeta) {
  await revokeSession(ctx.session.id);
  return issueSession(ctx.user.id, meta, true);
}

export async function verifyMfa(ctx: AuthContext, code: string, meta: ClientMeta): Promise<{ token: string }> {
  if (ctx.gate !== "mfa_verify") throw new AppError("mfa_not_required", 400);
  await limit(`mfa:user:${ctx.user.id}`, 6, 300);
  const tf = await prisma.twoFactorSecret.findUnique({ where: { userId: ctx.user.id } });
  if (!tf?.confirmedAt) throw new AppError("mfa_not_configured", 400);

  const clean = code.trim();
  let accepted = false;
  if (/^\d{6}$/.test(clean)) {
    const step = verifyTotp(decrypt(tf.secretCipher, key()), clean, Date.now(), tf.lastStep);
    if (step !== null) {
      // compare-and-set: two parallel requests with the same code cannot both succeed
      const r = await prisma.twoFactorSecret.updateMany({ where: { userId: ctx.user.id, OR: [{ lastStep: null }, { lastStep: { lt: step } }] }, data: { lastStep: step } });
      accepted = r.count === 1;
    }
  } else {
    const hashed = sha256Hex(normalizeRecoveryCode(clean));
    const r = await prisma.recoveryCode.updateMany({ where: { userId: ctx.user.id, codeHash: hashed, usedAt: null }, data: { usedAt: new Date() } });
    accepted = r.count === 1;
    if (accepted) await audit(prisma, { actorId: ctx.user.id, action: "auth.recovery_code_used", entityType: "User", entityId: ctx.user.id, ip: meta.ip });
  }
  if (!accepted) {
    await audit(prisma, { actorId: ctx.user.id, action: "auth.mfa_failed", entityType: "User", entityId: ctx.user.id, ip: meta.ip });
    throw new AppError("invalid_code", 401);
  }
  const { token } = await promote(ctx, meta);
  await audit(prisma, { actorId: ctx.user.id, action: "auth.mfa_verified", entityType: "User", entityId: ctx.user.id, ip: meta.ip });
  return { token };
}

export async function beginEnrollment(ctx: AuthContext): Promise<{ secret: string; uri: string }> {
  if (ctx.user.twoFactorEnabled) throw new AppError("mfa_already_enabled", 409);
  if (ctx.gate === "password_change") throw new AppError("password_change_required", 403);
  const secret = generateSecret();
  await prisma.twoFactorSecret.upsert({
    where: { userId: ctx.user.id },
    update: { secretCipher: encrypt(secret, key()), confirmedAt: null, lastStep: null },
    create: { userId: ctx.user.id, secretCipher: encrypt(secret, key()) },
  });
  return { secret, uri: otpauthUri(secret, ctx.user.username) };
}

export async function confirmEnrollment(ctx: AuthContext, code: string, meta: ClientMeta): Promise<{ token: string; recoveryCodes: string[] }> {
  if (ctx.user.twoFactorEnabled) throw new AppError("mfa_already_enabled", 409);
  await limit(`mfa-enroll:user:${ctx.user.id}`, 8, 300);
  const tf = await prisma.twoFactorSecret.findUnique({ where: { userId: ctx.user.id } });
  if (!tf || tf.confirmedAt) throw new AppError("enrollment_not_started", 400);
  const step = verifyTotp(decrypt(tf.secretCipher, key()), code.trim(), Date.now(), null);
  if (step === null) throw new AppError("invalid_code", 401);

  const codes = Array.from({ length: 10 }, () => newRecoveryCode());
  await prisma.$transaction([
    prisma.twoFactorSecret.update({ where: { userId: ctx.user.id }, data: { confirmedAt: new Date(), lastStep: step } }),
    prisma.user.update({ where: { id: ctx.user.id }, data: { twoFactorEnabled: true } }),
    prisma.recoveryCode.deleteMany({ where: { userId: ctx.user.id } }),
    prisma.recoveryCode.createMany({ data: codes.map((c) => ({ userId: ctx.user.id, codeHash: sha256Hex(normalizeRecoveryCode(c)) })) }),
  ]);
  await audit(prisma, { actorId: ctx.user.id, action: "auth.mfa_enrolled", entityType: "User", entityId: ctx.user.id, ip: meta.ip });
  const { token } = await promote(ctx, meta);
  return { token, recoveryCodes: codes }; // shown to the user exactly once
}

export async function changePassword(ctx: AuthContext, input: { current: string; next: string }, meta: ClientMeta): Promise<{ token: string }> {
  await limit(`pwchange:user:${ctx.user.id}`, 5, 600);
  if (!(await verifyPassword(ctx.user.passwordHash, input.current))) throw new AppError("invalid_credentials", 401);
  const policy = validatePassword(input.next, { username: ctx.user.username, fullName: ctx.user.fullName });
  if (!policy.ok) throw new AppError("weak_password", 422, policy.errors);
  if (await verifyPassword(ctx.user.passwordHash, input.next)) throw new AppError("password_reused", 422);
  await prisma.user.update({ where: { id: ctx.user.id }, data: { passwordHash: await hashPassword(input.next), mustChangePassword: false, passwordChangedAt: new Date() } });
  await revokeAllSessions(ctx.user.id);
  const { token } = await issueSession(ctx.user.id, meta, ctx.session.mfaVerified);
  await audit(prisma, { actorId: ctx.user.id, action: "auth.password_changed", entityType: "User", entityId: ctx.user.id, ip: meta.ip });
  return { token };
}

export async function acceptInvite(input: { token: string; password: string }, meta: ClientMeta): Promise<void> {
  await limit(`invite:ip:${meta.ip ?? "unknown"}`, 10, 900);
  const invite = await prisma.userInvite.findUnique({ where: { tokenHash: sha256Hex(input.token) }, include: { user: true } });
  if (!invite || invite.usedAt || invite.expiresAt < new Date()) throw new AppError("invalid_invite", 400);
  const policy = validatePassword(input.password, { username: invite.user.username, fullName: invite.user.fullName });
  if (!policy.ok) throw new AppError("weak_password", 422, policy.errors);
  const claimed = await prisma.userInvite.updateMany({ where: { id: invite.id, usedAt: null }, data: { usedAt: new Date() } });
  if (claimed.count !== 1) throw new AppError("invalid_invite", 400);
  await prisma.user.update({ where: { id: invite.userId }, data: { passwordHash: await hashPassword(input.password), mustChangePassword: false, passwordChangedAt: new Date() } });
  await audit(prisma, { actorId: invite.userId, action: "auth.invite_accepted", entityType: "User", entityId: invite.userId, ip: meta.ip });
}

export async function logout(ctx: AuthContext, meta: ClientMeta): Promise<void> {
  await revokeSession(ctx.session.id);
  await audit(prisma, { actorId: ctx.user.id, action: "auth.logout", entityType: "Session", entityId: ctx.session.id, ip: meta.ip });
}
