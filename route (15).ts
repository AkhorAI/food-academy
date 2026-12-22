import { route } from "../../../lib/api.ts";
import * as s from "../../../modules/standards/standards-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await s.listStandards(r.ctx!, Object.fromEntries(new URL(r.request.url).searchParams)) }));
export const POST = route({ auth: "ok" }, async (r) => ({ item: await s.createStandard(r.ctx!, r.body, r.meta) }));
