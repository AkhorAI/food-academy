import { route } from "../../../../lib/api.ts";
import { listAuditLogs, verifyAuditChain } from "../../../../modules/org/owner-service.ts";

export const GET = route({ auth: "ok" }, async (r) => {
  const u = new URL(r.request.url);
  return listAuditLogs(r.ctx!, { before: u.searchParams.get("before") ?? undefined, action: u.searchParams.get("action") ?? undefined, limit: Number(u.searchParams.get("limit") ?? 50) });
});
/** POST = verify the tamper-evident hash chain. */
export const POST = route({ auth: "ok" }, async (r) => verifyAuditChain(r.ctx!));
