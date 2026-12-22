// RFC 6238 TOTP (HMAC-SHA1, 30 s, 6 digits) implemented on node:crypto — no third-party dependency.
import { createHmac, randomBytes } from "node:crypto";

const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function base32Encode(buf: Buffer): string {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(s: string): Buffer {
  const clean = s.replace(/=+$/, "").replace(/\s+/g, "").toUpperCase();
  let bits = 0, value = 0; const out: number[] = [];
  for (const ch of clean) {
    const idx = B32.indexOf(ch);
    if (idx < 0) throw new Error("invalid base32");
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const generateSecret = (): string => base32Encode(randomBytes(20)); // 160-bit

export function hotp(secretB32: string, counter: bigint, digits = 6): string {
  const key = base32Decode(secretB32);
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(counter);
  const h = createHmac("sha1", key).update(msg).digest();
  const off = h[h.length - 1] & 0x0f;
  const bin = ((h[off] & 0x7f) << 24) | (h[off + 1] << 16) | (h[off + 2] << 8) | h[off + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export const stepOf = (nowMs: number, stepSec = 30): bigint => BigInt(Math.floor(nowMs / 1000 / stepSec));

/**
 * Verifies a code within ±window steps. Returns the matched step (so the caller can store it and reject replays),
 * or null. `lastStep` = last accepted step: any step <= lastStep is refused.
 */
export function verifyTotp(secretB32: string, code: string, nowMs: number, lastStep: bigint | null = null, window = 1, digits = 6): bigint | null {
  if (!/^\d+$/.test(code) || code.length !== digits) return null;
  const cur = stepOf(nowMs);
  for (let d = -window; d <= window; d++) {
    const step = cur + BigInt(d);
    if (lastStep !== null && step <= lastStep) continue;
    if (hotp(secretB32, step, digits) === code) return step;
  }
  return null;
}

export const otpauthUri = (secretB32: string, account: string, issuer = "Mom's Touch Academy") =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secretB32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;
