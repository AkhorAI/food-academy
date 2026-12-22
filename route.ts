import { route } from "../../../../../lib/api.ts";
import { AppError } from "../../../../../lib/errors.ts";
import * as svc from "../../../../../modules/people/people-service.ts";

/** POST /api/people/:id/:action — one audited endpoint per administrative action. */
export const POST = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params();
  const ctx = r.ctx!;
  switch (action) {
    case "transfer": return { item: await svc.transferEmployee(ctx, id, r.body, r.meta) };
    case "position": return { item: await svc.changePosition(ctx, id, r.body, r.meta) };
    case "terminate": return svc.terminateEmployee(ctx, id, r.body, r.meta);
    case "rehire": return svc.rehire(ctx, id, r.body, r.meta);
    case "suspend": await svc.setSuspended(ctx, id, r.body, r.meta); return { ok: true };
    case "role": return svc.changeRole(ctx, id, r.body, r.meta);
    case "resend-invite": return svc.resendInvite(ctx, id, r.meta);
    case "unlock": await svc.unlockUser(ctx, id, r.meta); return { ok: true };
    case "reset-mfa": await svc.resetMfa(ctx, id, r.body, r.meta); return { ok: true };
    default: throw new AppError("not_found", 404);
  }
});
