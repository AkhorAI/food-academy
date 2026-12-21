import { z } from "zod";
import { route } from "../../../../lib/api.ts";
import { login } from "../../../../modules/identity/service.ts";

const body = z.object({ email: z.string().email().max(200), password: z.string().min(1).max(256) });

export const POST = route({ auth: "none" }, async (r) => {
  const { token, next } = await login(body.parse(r.body), r.meta);
  r.setSession(token);
  return { next };
});
