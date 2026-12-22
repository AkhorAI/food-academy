import { route } from "../../../../lib/api.ts";
import * as l from "../../../../modules/learning/learning-service.ts";
import { AppError } from "../../../../lib/errors.ts";

export const POST = route({ auth: "ok" }, async (r) => {
  const { action } = await r.params();
  if (action === "create") return { item: await l.assignCourse(r.ctx!, r.body, r.meta) };
  if (action === "cancel") return l.cancelAssignment(r.ctx!, String((r.body as { id?: string }).id), r.meta);
  throw new AppError("not_found", 404);
});
