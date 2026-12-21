import { route } from "../../../../../lib/api.ts";
import * as l from "../../../../../modules/learning/learning-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ item: await l.getCourseForLearner(r.ctx!, (await r.params()).id) }));
