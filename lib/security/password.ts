import { hash, verify } from "@node-rs/argon2";

// OWASP-recommended Argon2id parameters (19 MiB, t=2, p=1). algorithm 2 = Argon2id.
const OPTS = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const hashPassword = (pw: string): Promise<string> => hash(pw, OPTS);

export async function verifyPassword(hashed: string, pw: string): Promise<boolean> {
  try { return await verify(hashed, pw); } catch { return false; }
}

let dummy: Promise<string> | undefined;
/** Burn the same CPU time for unknown e-mails so response time does not reveal which accounts exist. */
export async function dummyVerify(pw: string): Promise<void> {
  dummy ??= hashPassword("dummy-password-for-timing-equalisation");
  await verifyPassword(await dummy, pw);
}
