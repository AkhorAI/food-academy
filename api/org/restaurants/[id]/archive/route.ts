import { z } from "zod";
import { route } from "../../../../../../lib/api.ts";
import { setRestaurantArchived } from "../../../../../../modules/org/org-service.ts";

const body = z.object({ archive: z.boolean(), reason: z.string() });
export const POST = route({ auth: "ok" }, async (r) => { const b = body.parse(r.body); return { item: await setRestaurantArchived(r.ctx!, (await r.params()).id, b.archive, b.reason, r.meta) }; });
