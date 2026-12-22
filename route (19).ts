import { route } from "../../../../../lib/api.ts";
import * as c from "../../../../../modules/content/content-service.ts";
import { AppError } from "../../../../../lib/errors.ts";

export const GET = route({ auth: "ok" }, async (r) => {
  const url = new URL(r.request.url);
  return { item: await c.getLessonEditor(r.ctx!, (await r.params()).id, url.searchParams.get("version") ?? undefined) };
});
/** POST { action: "new-version" } | { action: "prereq", requiresId, on } */
export const POST = route({ auth: "ok" }, async (r) => {
  const { id } = await r.params(); const b = r.body as { action?: string; requiresId?: string; on?: boolean };
  if (b.action === "new-version") return c.startNewVersion(r.ctx!, id, r.meta);
  if (b.action === "prereq") return c.setPrerequisite(r.ctx!, id, String(b.requiresId), b.on !== false, r.meta);
  throw new AppError("not_found", 404);
});
