import { route } from "../../../../../lib/api.ts";
import { renameRegion } from "../../../../../modules/org/org-service.ts";

export const PUT = route({ auth: "ok" }, async (r) => ({ item: await renameRegion(r.ctx!, (await r.params()).id, r.body, r.meta) }));
