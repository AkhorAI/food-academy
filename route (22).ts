import { route } from "../../../lib/api.ts";
import * as l from "../../../modules/learning/learning-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await l.myCourses(r.ctx!) }));
