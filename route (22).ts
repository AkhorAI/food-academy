import { route } from "../../../../../lib/api.ts";
import * as q from "../../../../../modules/quiz/quiz-service.ts";
import { AppError } from "../../../../../lib/errors.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ item: await q.getQuestionEditor(r.ctx!, (await r.params()).id) }));
export const PUT = route({ auth: "ok" }, async (r) => q.updateQuestion(r.ctx!, (await r.params()).id, r.body, r.meta));
/** POST { step: submit|approve|reject|publish|archive } or { lang, status } for translation review */
export const POST = route({ auth: "ok" }, async (r) => {
  const { id } = await r.params(); const b = r.body as { step?: string; lang?: string; status?: string };
  if (b.step) return q.transitionQuestion(r.ctx!, id, b.step, r.meta);
  if (b.lang) return q.setQuestionTranslationStatus(r.ctx!, id, b.lang, String(b.status), r.meta);
  throw new AppError("validation_error", 400);
});
