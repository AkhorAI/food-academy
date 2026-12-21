import { route } from "../../../../lib/api.ts";
import { createRestaurant } from "../../../../modules/org/org-service.ts";

export const POST = route({ auth: "ok" }, async (r) => ({ item: await createRestaurant(r.ctx!, r.body, r.meta) }));
