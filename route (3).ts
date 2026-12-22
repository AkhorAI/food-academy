import { route } from "../../../lib/api.ts";
import * as s from "../../../modules/analytics/analytics-service.ts";

export const GET = route({ auth: "ok" }, async (r) => { const q = Object.fromEntries(new URL(r.request.url).searchParams); return { ...(await s.restaurantMetrics(r.ctx!, q)), attention: await s.attentionList(r.ctx!) }; });
