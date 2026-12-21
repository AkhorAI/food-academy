import { route } from "../../../../../lib/api.ts";
import { getRestaurantDetail, updateRestaurant } from "../../../../../modules/org/org-service.ts";

export const GET = route({ auth: "ok" }, async (r) => { const d = await getRestaurantDetail(r.ctx!, (await r.params()).id); return { ...d, history: d.history }; });
export const PUT = route({ auth: "ok" }, async (r) => ({ item: await updateRestaurant(r.ctx!, (await r.params()).id, r.body, r.meta) }));
