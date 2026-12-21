// Length-first policy (NIST SP 800-63B spirit): long passphrases, block obvious/known-bad values.
const COMMON = new Set([
  "password", "password1", "123456789012", "qwertyuiopasdf", "letmein", "admin", "welcome", "iloveyou",
  "momstouch", "momstouch123", "momtouch", "changeme", "passw0rd", "1234567890123",
]);

export interface PolicyResult { ok: boolean; errors: string[] }

export function validatePassword(pw: string, ctx: { email?: string; fullName?: string } = {}): PolicyResult {
  const errors: string[] = [];
  if (pw.length < 14) errors.push("too_short");
  if (pw.length > 128) errors.push("too_long");
  const low = pw.toLowerCase();
  if ([...COMMON].some((c) => low.includes(c))) errors.push("too_common");
  const local = ctx.email?.split("@")[0]?.toLowerCase();
  if (local && local.length >= 4 && low.includes(local)) errors.push("contains_email");
  for (const part of (ctx.fullName ?? "").toLowerCase().split(/\s+/)) if (part.length >= 4 && low.includes(part)) errors.push("contains_name");
  if (/^(.)\1+$/.test(pw)) errors.push("repeated_char");
  if (new Set(pw).size < 6) errors.push("low_variety");
  return { ok: errors.length === 0, errors };
}
