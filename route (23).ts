import { route } from "../../../../lib/api.ts";
import * as q from "../../../../modules/quiz/quiz-service.ts";

export const GET = route({ auth: "ok" }, async (r) => q.listQuestions(r.ctx!, Object.fromEntries(new URL(r.request.url).searchParams)));
export const POST = route({ auth: "ok" }, async (r) => ({ item: await q.createQuestion(r.ctx!, r.body, r.meta) }));
