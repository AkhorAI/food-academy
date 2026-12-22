import { route } from "../../../lib/api.ts";
import * as p from "../../../modules/practical/practical-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ item: await p.practicalBoard(r.ctx!), options: await p.assignOptions(r.ctx!) }));
export const POST = route({ auth: "ok" }, async (r) => ({ item: await p.assignPractical(r.ctx!, r.body, r.meta) }));
