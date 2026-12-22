import { route } from "../../../../../lib/api.ts";
import * as q from "../../../../../modules/quiz/quiz-service.ts";

export const POST = route({ auth: "ok" }, async (r) => q.startAttempt(r.ctx!, (await r.params()).id, r.meta));
