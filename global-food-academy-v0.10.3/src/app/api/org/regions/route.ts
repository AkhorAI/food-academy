import { route } from "../../../../lib/api.ts";
import { createRegion } from "../../../../modules/org/org-service.ts";

export const POST = route({ auth: "ok" }, async (r) => ({ item: await createRegion(r.ctx!, r.body, r.meta) }));
