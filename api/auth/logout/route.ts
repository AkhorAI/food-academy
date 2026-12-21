import { route } from "../../../../lib/api.ts";
import { logout } from "../../../../modules/identity/service.ts";

export const POST = route({ auth: "any" }, async (r) => {
  await logout(r.ctx!, r.meta);
  r.clearSession();
  return { ok: true };
});
