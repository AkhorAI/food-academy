import { route } from "../../../../../lib/api.ts";
import * as p from "../../../../../modules/practical/practical-service.ts";
import { AppError } from "../../../../../lib/errors.ts";

/** GET .../:id/view · POST .../:id/evaluate | decide | retrain */
export const GET = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params();
  if (action !== "view") throw new AppError("not_found", 404);
  return { item: await p.getAssessment(r.ctx!, id) };
});
export const POST = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params();
  if (action === "evaluate") return p.evaluate(r.ctx!, id, r.body, r.meta);
  if (action === "decide") return p.decide(r.ctx!, id, r.body, r.meta);
  if (action === "retrain") return p.startRetraining(r.ctx!, id, r.meta);
  throw new AppError("not_found", 404);
});
