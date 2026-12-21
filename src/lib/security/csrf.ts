import { createHmac } from "node:crypto";
import { safeEqual } from "./tokens.ts";

/** CSRF token is derived from the session (HMAC) — nothing to store, invalid once the session changes. */
export const csrfTokenFor = (sessionId: string, secret: string): string =>
  createHmac("sha256", secret).update(`csrf:${sessionId}`).digest("base64url");

export const verifyCsrf = (sessionId: string, presented: string | null | undefined, secret: string): boolean =>
  !!presented && safeEqual(csrfTokenFor(sessionId, secret), presented);

/** Defence in depth: state-changing requests must come from our own origin. */
export function originAllowed(originHeader: string | null, refererHeader: string | null, appOrigin: string): boolean {
  if (originHeader) return originHeader === appOrigin;
  if (refererHeader) { try { return new URL(refererHeader).origin === appOrigin; } catch { return false; } }
  return false; // no Origin and no Referer on a mutation -> refuse
}
