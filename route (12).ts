import { route } from "../../../../lib/api.ts";
import * as s from "../../../../modules/standards/standards-service.ts";
import { AppError } from "../../../../lib/errors.ts";

export const GET = route({ auth: "ok" }, async (r) => ({ item: await s.getStandardForReader(r.ctx!, (await r.params()).id) }));
/** POST { action: "new-version" } */
export const POST = route({ auth: "ok" }, async (r) => {
  if ((r.body as { action?: string }).action === "new-version") return s.startNewStandardVersion(r.ctx!, (await r.params()).id, r.meta);
  throw new AppError("not_found", 404);
});
