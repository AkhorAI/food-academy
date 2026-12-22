import { route } from "../../../../../lib/api.ts";
import * as s from "../../../../../modules/inspection/inspection-service.ts";
export const POST = route({ auth: "ok" }, async (r) => { const { id, action } = await r.params(); return s.correctiveAction(r.ctx!, id, action, r.body, r.meta); });
