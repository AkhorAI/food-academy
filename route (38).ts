import { route } from "../../../../lib/api.ts";
import { createCountry, listCountries } from "../../../../modules/org/owner-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await listCountries(r.ctx!) }));
export const POST = route({ auth: "ok" }, async (r) => ({ item: await createCountry(r.ctx!, r.body, r.meta) }));
