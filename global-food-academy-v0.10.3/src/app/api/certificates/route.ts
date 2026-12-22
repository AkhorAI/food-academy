import { route } from "../../../lib/api.ts";
import * as q from "../../../modules/quiz/quiz-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await q.myCertificates(r.ctx!) }));
