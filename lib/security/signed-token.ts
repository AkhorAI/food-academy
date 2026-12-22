import { createHmac, timingSafeEqual } from "node:crypto";

const b64 = (b: Buffer) => b.toString("base64url");

/** HMAC-signed, expiring token carrying a small JSON payload. */
export function signToken(payload: Record<string, unknown>, secret: string, ttlSec: number, now = Date.now()): string {
  const body = b64(Buffer.from(JSON.stringify({ ...payload, exp: Math.floor(now / 1000) + ttlSec })));
  return `${body}.${b64(createHmac("sha256", secret).update(body).digest())}`;
}

export function verifyToken<T extends Record<string, unknown>>(token: string, secret: string, now = Date.now()): (T & { exp: number }) | null {
  const [body, sig, extra] = token.split(".");
  if (!body || !sig || extra !== undefined) return null;
  const want = createHmac("sha256", secret).update(body).digest();
  let got: Buffer; try { got = Buffer.from(sig, "base64url"); } catch { return null; }
  if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (typeof p.exp !== "number" || p.exp < Math.floor(now / 1000)) return null;
    return p;
  } catch { return null; }
}
