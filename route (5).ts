import { route } from "../../../../../lib/api.ts";
import * as p from "../../../../../modules/practical/practical-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ item: await p.getTemplateEditor(r.ctx!, (await r.params()).id) }));
export const PUT = route({ auth: "ok" }, async (r) => p.updateTemplate(r.ctx!, (await r.params()).id, r.body, r.meta));
export const POST = route({ auth: "ok" }, async (r) => p.transitionTemplate(r.ctx!, (await r.params()).id, String((r.body as { step?: string }).step), r.meta));
