import { route } from "../../../../../lib/api.ts";
import * as s from "../../../../../modules/analytics/analytics-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ item: await s.employeeDetail(r.ctx!, (await r.params()).id) }));
