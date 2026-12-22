import { route } from "../../../../lib/api.ts";
import * as p from "../../../../modules/practical/practical-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await p.listTemplates(r.ctx!) }));
export const POST = route({ auth: "ok" }, async (r) => ({ item: await p.createTemplate(r.ctx!, r.body, r.meta) }));
