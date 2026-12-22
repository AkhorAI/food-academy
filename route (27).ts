import { route } from "../../../../../../lib/api.ts";
import * as c from "../../../../../../modules/content/content-service.ts";
import { AppError } from "../../../../../../lib/errors.ts";

/** POST /api/studio/versions/:id/{submit|approve|reject|publish|archive|translation} */
export const POST = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params(); const b = r.body as { note?: string; lang?: string; status?: string };
  if (action === "translation") return c.saveTranslation(r.ctx!, id, r.body, r.meta);
  if (action === "translation-status") return c.setTranslationStatus(r.ctx!, id, String(b.lang), String(b.status), r.meta);
  if (["submit", "approve", "reject", "publish", "archive"].includes(action)) return c.transitionVersion(r.ctx!, id, action as "submit", b.note, r.meta);
  throw new AppError("not_found", 404);
});
