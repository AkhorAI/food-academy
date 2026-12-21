import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Cryptographically random opaque token (URL-safe). 32 bytes = 256 bits of entropy. */
export const newToken = (bytes = 32): string => randomBytes(bytes).toString("base64url");
export const sha256Hex = (v: string): string => createHash("sha256").update(v).digest("hex");

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Human-friendly one-time recovery code, e.g. "7KQ2-MX9D-4HTP" (~50 bits; stored as SHA-256, single use). */
export function newRecoveryCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
  const bytes = randomBytes(12);
  const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
}
export const normalizeRecoveryCode = (c: string) => c.trim().toUpperCase().replace(/\s+/g, "");
