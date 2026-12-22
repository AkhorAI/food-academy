import { route } from "../../../../../../lib/api.ts";
import * as l from "../../../../../../modules/learning/learning-service.ts";
import { AppError } from "../../../../../../lib/errors.ts";

/** GET .../lessons/:id/open · POST .../heartbeat {seconds} · POST .../complete */
export const GET = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params();
  if (action !== "open") throw new AppError("not_found", 404);
  return { item: await l.getLesson(r.ctx!, id) };
});
export const POST = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params();
  if (action === "heartbeat") return l.heartbeat(r.ctx!, id, Number((r.body as { seconds?: number }).seconds));
  if (action === "complete") return l.completeLesson(r.ctx!, id, r.meta);
  throw new AppError("not_found", 404);
});
