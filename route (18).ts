import { route } from "../../../../lib/api.ts";
import * as c from "../../../../modules/content/content-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await c.listCourses(r.ctx!) }));
export const POST = route({ auth: "ok" }, async (r) => ({ item: await c.createCourse(r.ctx!, r.body, r.meta) }));
