import { route } from "../../../../../../lib/api.ts";
import * as s from "../../../../../../modules/standards/standards-service.ts";
import { AppError } from "../../../../../../lib/errors.ts";

/** Same actions as lessons: translation | translation-status | submit | approve | reject | publish | archive; plus meta | ack */
export const POST = route({ auth: "ok" }, async (r) => {
  const { id, action } = await r.params(); const b = r.body as { note?: string; lang?: string; status?: string };
  if (action === "translation") return s.saveStandardTranslation(r.ctx!, id, r.body, r.meta);
  if (action === "translation-status") return s.setStandardTranslationStatus(r.ctx!, id, String(b.lang), String(b.status), r.meta);
  if (action === "meta") return s.setStandardMeta(r.ctx!, id, r.body, r.meta);
  if (action === "ack") return s.acknowledge(r.ctx!, id, r.meta);
  if (["submit", "approve", "reject", "publish", "archive"].includes(action)) return s.transitionStandard(r.ctx!, id, action, b.note, r.meta);
  throw new AppError("not_found", 404);
});
