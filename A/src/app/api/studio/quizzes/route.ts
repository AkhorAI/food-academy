import { route } from "../../../../lib/api.ts";
import * as q from "../../../../modules/quiz/quiz-service.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ items: await q.listQuizzes(r.ctx!) }));
export const POST = route({ auth: "ok" }, async (r) => ({ item: await q.createQuiz(r.ctx!, r.body, r.meta) }));
