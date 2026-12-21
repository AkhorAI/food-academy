import { route } from "../../../../lib/api.ts";
import { getFreezeOverview, setFreeze } from "../../../../modules/org/owner-service.ts";

export const GET = route({ auth: "ok" }, async (r) => getFreezeOverview(r.ctx!));
export const POST = route({ auth: "ok" }, async (r) => { await setFreeze(r.ctx!, r.body, r.meta); return { ok: true }; });
