import { route } from "../../../../../lib/api.ts";
import * as s from "../../../../../modules/inspection/inspection-service.ts";
export const GET = route({ auth: "ok" }, async (r) => ({ item: await s.getTemplateEditor(r.ctx!, (await r.params()).id) }));
export const PUT = route({ auth: "ok" }, async (r) => s.updateTemplate(r.ctx!, (await r.params()).id, r.body, r.meta));
export const POST = route({ auth: "ok" }, async (r) => s.transitionTemplate(r.ctx!, (await r.params()).id, String((r.body as { step?: string }).step), r.meta));
