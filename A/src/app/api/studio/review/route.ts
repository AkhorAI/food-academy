import { route } from "../../../../lib/api.ts";
import * as c from "../../../../modules/content/content-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await c.reviewQueue(r.ctx!) }));
