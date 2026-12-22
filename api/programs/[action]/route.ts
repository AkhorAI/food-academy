import { route } from "../../../../lib/api.ts";
import * as l from "../../../../modules/learning/learning-service.ts";
import { AppError } from "../../../../lib/errors.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ item: await l.listPrograms(r.ctx!) }));
export const POST = route({ auth: "ok" }, async (r) => {
  const { action } = await r.params();
  if (action === "set") return l.setProgram(r.ctx!, r.body, true, r.meta);
  if (action === "remove") return l.setProgram(r.ctx!, r.body, false, r.meta);
  throw new AppError("not_found", 404);
});
