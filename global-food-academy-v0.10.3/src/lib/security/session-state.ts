// Pure decision logic: what may this session do right now?
import type { Role } from "../rbac/permissions.ts";

export type SessionGate = "ok" | "password_change" | "mfa_enroll" | "mfa_verify";

export interface GateInput {
  mustChangePassword: boolean;
  twoFactorEnabled: boolean;
  mfaVerified: boolean;
  mfaRequired: boolean;
}

/** Order matters: forced password change first, then 2FA enrolment, then 2FA verification. */
export function sessionGate(i: GateInput): SessionGate {
  if (i.mustChangePassword) return "password_change";
  if (i.mfaRequired && !i.twoFactorEnabled) return "mfa_enroll";
  if (i.twoFactorEnabled && !i.mfaVerified) return "mfa_verify";
  return "ok";
}

/** 2FA is mandatory for every high-privilege role; optional (but available) for the rest. */
const MFA_ROLES: ReadonlySet<Role> = new Set<Role>(["OWNER", "COUNTRY_CEO", "REGIONAL_DIRECTOR", "AUDITOR", "QUALITY_MANAGER", "TRAINING_MANAGER"]);
export const mfaRequiredFor = (roles: Role[], hasGlobalScope: boolean): boolean => hasGlobalScope || roles.some((r) => MFA_ROLES.has(r));

export const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000; // 12 h hard limit
export const SESSION_IDLE_MS = 30 * 60 * 1000;          // 30 min inactivity
export const PRE_MFA_MS = 10 * 60 * 1000;               // password OK but 2FA not yet passed

export interface Timed { createdAt: Date; lastSeenAt: Date; expiresAt: Date; revokedAt: Date | null; mfaVerified: boolean }
export function sessionAlive(s: Timed, now: number, gate: SessionGate): boolean {
  if (s.revokedAt) return false;
  if (s.expiresAt.getTime() <= now) return false;
  if (now - s.lastSeenAt.getTime() > SESSION_IDLE_MS) return false;
  if (gate === "mfa_verify" && now - s.createdAt.getTime() > PRE_MFA_MS) return false;
  return true;
}
