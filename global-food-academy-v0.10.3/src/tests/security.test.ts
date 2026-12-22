import { test } from "node:test";
import assert from "node:assert/strict";
import { base32Encode, base32Decode, hotp, verifyTotp, stepOf, generateSecret } from "../lib/security/totp.ts";
import { encrypt, decrypt } from "../lib/security/crypto.ts";
import { newToken, sha256Hex, newRecoveryCode, normalizeRecoveryCode } from "../lib/security/tokens.ts";
import { csrfTokenFor, verifyCsrf, originAllowed } from "../lib/security/csrf.ts";
import { validatePassword } from "../lib/security/password-policy.ts";
import { MemoryRateLimiter } from "../lib/security/rate-limit.ts";
import { sessionGate, mfaRequiredFor, sessionAlive, SESSION_IDLE_MS } from "../lib/security/session-state.ts";
import { can, inScope } from "../lib/rbac/permissions.ts";
import { scopeFromGrants } from "../lib/rbac/scope.ts";
import { randomBytes } from "node:crypto";

// RFC 6238 Appendix B test vectors (secret = ASCII "12345678901234567890", SHA-1)
const RFC_SECRET = base32Encode(Buffer.from("12345678901234567890"));
test("base32 round trip + RFC secret", () => {
  assert.equal(RFC_SECRET, "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
  assert.deepEqual(base32Decode(RFC_SECRET), Buffer.from("12345678901234567890"));
});
test("TOTP matches RFC 6238 vectors (8 digits)", () => {
  const vec: [number, string][] = [[59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"], [1234567890, "89005924"], [2000000000, "69279037"]];
  for (const [t, code] of vec) assert.equal(hotp(RFC_SECRET, BigInt(Math.floor(t / 30)), 8), code);
});
test("TOTP verify: window, wrong code, replay protection", () => {
  const now = 1_700_000_000_000;
  const code = hotp(RFC_SECRET, stepOf(now));
  const step = verifyTotp(RFC_SECRET, code, now);
  assert.equal(step, stepOf(now));
  assert.equal(verifyTotp(RFC_SECRET, code, now, step), null, "replay of same step must fail");
  assert.notEqual(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, stepOf(now) - 1n), now), null, "previous step accepted (clock skew)");
  assert.equal(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, stepOf(now) - 3n), now), null, "3 steps old rejected");
  assert.equal(verifyTotp(RFC_SECRET, "12345", now), null);
  assert.equal(verifyTotp(RFC_SECRET, "abcdef", now), null);
  assert.match(generateSecret(), /^[A-Z2-7]{32}$/);
});
test("AES-256-GCM round trip, tamper and wrong key detection", () => {
  const key = randomBytes(32), other = randomBytes(32);
  const c = encrypt("JBSWY3DPEHPK3PXP", key);
  assert.equal(decrypt(c, key), "JBSWY3DPEHPK3PXP");
  assert.notEqual(encrypt("x", key), encrypt("x", key), "random IV");
  assert.throws(() => decrypt(c, other));
  const parts = c.split("."); parts[3] = Buffer.from("tampered").toString("base64url");
  assert.throws(() => decrypt(parts.join("."), key));
  assert.throws(() => encrypt("x", Buffer.alloc(16)));
});
test("tokens & recovery codes", () => {
  assert.notEqual(newToken(), newToken());
  assert.equal(sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.match(newRecoveryCode(), /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(normalizeRecoveryCode(" abcd-efgh-jklm "), "ABCD-EFGH-JKLM");
});
test("CSRF token bound to session; origin check", () => {
  const s = "secret-secret-secret-secret-secret-1234";
  const t = csrfTokenFor("sess1", s);
  assert.ok(verifyCsrf("sess1", t, s));
  assert.ok(!verifyCsrf("sess2", t, s));
  assert.ok(!verifyCsrf("sess1", null, s));
  assert.ok(!verifyCsrf("sess1", t + "x", s));
  assert.ok(originAllowed("https://a.com", null, "https://a.com"));
  assert.ok(!originAllowed("https://evil.com", null, "https://a.com"));
  assert.ok(originAllowed(null, "https://a.com/page", "https://a.com"));
  assert.ok(!originAllowed(null, null, "https://a.com"));
});
test("password policy", () => {
  assert.ok(validatePassword("correct-horse-battery-staple").ok);
  assert.deepEqual(validatePassword("short").errors.includes("too_short"), true);
  assert.ok(validatePassword("MomsTouch123456789").errors.includes("too_common"));
  assert.ok(validatePassword("ownerowner-xyz-12345", { username: "owner" }).errors.includes("contains_username"));
  assert.ok(validatePassword("aaaaaaaaaaaaaaaa").errors.includes("repeated_char"));
});
test("rate limiter: blocks after limit, resets after window", async () => {
  let t = 0; const rl = new MemoryRateLimiter(() => t);
  for (let i = 0; i < 3; i++) assert.ok((await rl.hit("k", 3, 60)).allowed);
  const r = await rl.hit("k", 3, 60); assert.ok(!r.allowed); assert.ok(r.retryAfterSec > 0);
  assert.ok((await rl.hit("other", 3, 60)).allowed);
  t += 61_000; assert.ok((await rl.hit("k", 3, 60)).allowed);
});
test("session gate order and 2FA requirement", () => {
  const base = { mustChangePassword: false, twoFactorEnabled: true, mfaVerified: true, mfaRequired: true };
  assert.equal(sessionGate(base), "ok");
  assert.equal(sessionGate({ ...base, mfaVerified: false }), "mfa_verify");
  assert.equal(sessionGate({ ...base, twoFactorEnabled: false, mfaVerified: false }), "mfa_enroll");
  assert.equal(sessionGate({ ...base, mustChangePassword: true }), "password_change");
  assert.equal(sessionGate({ ...base, mfaRequired: false, twoFactorEnabled: false, mfaVerified: false }), "ok");
  assert.ok(mfaRequiredFor(["OWNER"], true)); assert.ok(mfaRequiredFor(["COUNTRY_CEO"], false)); assert.ok(!mfaRequiredFor(["STAFF"], false));
});
test("session expiry: revoked, absolute, idle, pre-MFA window", () => {
  const now = 10_000_000_000;
  const s = { createdAt: new Date(now - 1000), lastSeenAt: new Date(now - 1000), expiresAt: new Date(now + 1000), revokedAt: null, mfaVerified: true };
  assert.ok(sessionAlive(s, now, "ok"));
  assert.ok(!sessionAlive({ ...s, revokedAt: new Date() }, now, "ok"));
  assert.ok(!sessionAlive({ ...s, expiresAt: new Date(now - 1) }, now, "ok"));
  assert.ok(!sessionAlive({ ...s, lastSeenAt: new Date(now - SESSION_IDLE_MS - 1) }, now, "ok"));
  assert.ok(!sessionAlive({ ...s, createdAt: new Date(now - 11 * 60_000) }, now, "mfa_verify"));
});
test("RBAC: default deny + scope boundaries (country A vs B)", () => {
  const ceoA = [{ role: "COUNTRY_CEO" as const, scopeType: "COUNTRY" as const, countryId: "cA-xxxxxxxx" }];
  assert.ok(can(ceoA, "restaurant:manage", { countryId: "cA-xxxxxxxx" }));
  assert.ok(!can(ceoA, "restaurant:manage", { countryId: "cB-xxxxxxxx" }), "CEO of A must not manage B");
  assert.ok(!can(ceoA, "system:freeze", { countryId: "cA-xxxxxxxx" }), "CEO cannot freeze");
  assert.ok(!can(ceoA, "country:manage", { countryId: "cA-xxxxxxxx" }), "CEO cannot create countries");
  assert.ok(!can([], "quiz:take", {}));
  const owner = [{ role: "OWNER" as const, scopeType: "GLOBAL" as const }];
  assert.ok(can(owner, "system:freeze", {}) && can(owner, "country:manage", { countryId: "any" }));
  assert.ok(!inScope({ role: "STAFF", scopeType: "RESTAURANT", restaurantId: "r1" }, { restaurantId: "r2" }));
  assert.ok(!inScope({ role: "STAFF", scopeType: "COUNTRY", countryId: null }, { countryId: null }), "null scope never matches");
});
test("RLS context from grants", () => {
  assert.deepEqual(scopeFromGrants([{ role: "OWNER", scopeType: "GLOBAL" }]), { isGlobal: true, countryIds: [] });
  const s = scopeFromGrants([{ role: "COUNTRY_CEO", scopeType: "COUNTRY", countryId: "cA-xxxxxxxx" }, { role: "STAFF", scopeType: "RESTAURANT", countryId: "cA-xxxxxxxx", restaurantId: "r1" }]);
  assert.equal(s.isGlobal, false); assert.deepEqual(s.countryIds, ["cA-xxxxxxxx"]);
  assert.deepEqual(scopeFromGrants([{ role: "STAFF", scopeType: "COUNTRY", countryId: "x'; DROP" }]).countryIds, [], "malformed ids are dropped");
});

test("username format", async () => {
  const { isValidUsername, normalizeUsername } = await import("../modules/org/validators.ts");
  assert.ok(isValidUsername(normalizeUsername("  Shams_Surasi ")));
  for (const bad of ["ab", "a b", "-abc", "x@y.com", "<script>", "a".repeat(41)]) assert.ok(!isValidUsername(bad), bad);
});

test("database URL cleaning (Prisma P1013)", async () => {
  const { cleanDbUrl, runtimeDbUrl } = await import("../lib/db-url.ts");
  const good = "postgresql://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require";
  assert.ok(cleanDbUrl(good).ok);
  assert.equal(cleanDbUrl(`"${good}"`).url, good);
  assert.equal(cleanDbUrl(`psql '${good}'`).url, good);
  assert.equal(cleanDbUrl(`DATABASE_URL=${good}`).url, good);
  for (const bad of ["", "   ", "neon.tech/db", "mysql://u:p@h/db", "https://example.com", "postgresql://"]) assert.ok(!cleanDbUrl(bad).ok, bad);
  assert.match(runtimeDbUrl({ DATABASE_URL: good }), /pgbouncer=true/);
  assert.throws(() => runtimeDbUrl({ DATABASE_URL: "" }), /DATABASE_URL is empty/);
  assert.ok(runtimeDbUrl({ APP_DATABASE_URL: good.replace("u:p", "academy_app:x"), DATABASE_URL: "garbage" }).includes("academy_app"));
});
