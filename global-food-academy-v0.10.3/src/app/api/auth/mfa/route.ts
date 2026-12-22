import { z } from "zod";
import { route } from "../../../../lib/api.ts";
import { verifyMfa } from "../../../../modules/identity/service.ts";

const body = z.object({ code: z.string().min(6).max(20) });

export const POST = route({ auth: "any", gates: ["mfa_verify"] }, async (r) => {
  const { token } = await verifyMfa(r.ctx!, body.parse(r.body).code, r.meta);
  r.setSession(token);
  return { next: "ok" };
});
