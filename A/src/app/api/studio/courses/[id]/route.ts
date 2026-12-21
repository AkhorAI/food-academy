import { route } from "../../../../../lib/api.ts";
import * as c from "../../../../../modules/content/content-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ item: await c.getCourseTree(r.ctx!, (await r.params()).id) }));
/** POST body: { status: "PUBLISHED" | "ARCHIVED" } */
export const POST = route({ auth: "ok" }, async (r) => c.setCourseStatus(r.ctx!, (await r.params()).id, (r.body as { status: "PUBLISHED" | "ARCHIVED" }).status, r.meta));
