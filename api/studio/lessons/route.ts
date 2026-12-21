import { route } from "../../../../lib/api.ts";
import * as c from "../../../../modules/content/content-service.ts";

export const POST = route({ auth: "ok" }, async (r) => ({ item: await c.addLesson(r.ctx!, r.body, r.meta) }));
