import { route } from "../../../../../lib/api.ts";
import * as s from "../../../../../modules/inspection/inspection-service.ts";
export const GET = route({ auth: "ok" }, async (r) => ({ items: await s.restaurantPeople(r.ctx!, (await r.params()).id) }));
