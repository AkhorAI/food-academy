import { route } from "../../../../../lib/api.ts";
import * as s from "../../../../../modules/inspection/inspection-service.ts";
import { AppError } from "../../../../../lib/errors.ts";

/** GET .../:id/view · POST .../:id/complete | cancel */
export const GET = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params(); if (action !== "view") throw new AppError("not_found", 404);
  return { item: await s.getInspection(r.ctx!, id) };
});
export const POST = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params();
  if (action === "complete") return s.completeInspection(r.ctx!, id, r.body, r.meta);
  if (action === "cancel") return s.cancelInspection(r.ctx!, id, r.meta);
  throw new AppError("not_found", 404);
});
