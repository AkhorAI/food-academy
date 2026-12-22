import { route } from "../../../../../../lib/api.ts";
import * as q from "../../../../../../modules/quiz/quiz-service.ts";
import { AppError } from "../../../../../../lib/errors.ts";

/** GET .../attempts/:id/state · POST .../answer {attemptQuestionId, optionIds} · POST .../submit */
export const GET = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params();
  if (action !== "state") throw new AppError("not_found", 404);
  return { item: await q.getAttempt(r.ctx!, id, r.meta) };
});
export const POST = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params();
  if (action === "answer") return q.saveAnswer(r.ctx!, id, r.body, r.meta);
  if (action === "submit") return q.submitAttempt(r.ctx!, id, r.meta);
  throw new AppError("not_found", 404);
});
