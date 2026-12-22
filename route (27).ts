import { route } from "../../../../../lib/api.ts";
import { getCountryDetail, updateCountrySettings } from "../../../../../modules/org/org-service.ts";

export const GET = route({ auth: "ok" }, async (r) => getCountryDetail(r.ctx!, (await r.params()).id));
export const PUT = route({ auth: "ok" }, async (r) => ({ item: await updateCountrySettings(r.ctx!, (await r.params()).id, r.body, r.meta) }));
