import { route } from "../../../../../../lib/api.ts";
import * as q from "../../../../../../modules/quiz/quiz-service.ts";
import { AppError } from "../../../../../../lib/errors.ts";

/** POST .../questions {questionIds} | .../publish */
export const POST = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params();
  if (action === "questions") return q.setQuizQuestions(r.ctx!, id, r.body, r.meta);
  if (action === "publish") return q.publishQuiz(r.ctx!, id, r.meta);
  throw new AppError("not_found", 404);
});
