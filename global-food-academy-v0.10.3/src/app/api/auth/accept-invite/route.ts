import { z } from "zod";
import { route } from "../../../../lib/api.ts";
import { acceptInvite } from "../../../../modules/identity/service.ts";

const body = z.object({ token: z.string().min(20).max(200), password: z.string().min(1).max(256) });

export const POST = route({ auth: "none" }, async (r) => {
  await acceptInvite(body.parse(r.body), r.meta);
  return { ok: true };
});
