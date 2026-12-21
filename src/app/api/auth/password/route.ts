import { z } from "zod";
import { route } from "../../../../lib/api.ts";
import { changePassword } from "../../../../modules/identity/service.ts";

const body = z.object({ current: z.string().min(1).max(256), next: z.string().min(1).max(256) });

export const POST = route({ auth: "any", gates: ["password_change", "ok", "mfa_enroll"] }, async (r) => {
  const { token } = await changePassword(r.ctx!, body.parse(r.body), r.meta);
  r.setSession(token);
  return { ok: true };
});
