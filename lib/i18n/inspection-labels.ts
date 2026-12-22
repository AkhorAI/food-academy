import type { Lang } from "./config.ts";
import { t, type MsgKey } from "./messages.ts";

const KEYS = ["insp.pass", "insp.fail", "insp.na", "insp.note", "insp.responsible", "insp.photo", "insp.complete", "insp.score", "insp.passed", "insp.failed", "insp.findings", "insp.mandatory", "insp.cancel", "insp.start", "insp.restaurant", "insp.checklist",
  "ca.assign", "ca.start", "ca.resolve", "ca.verify", "ca.reopen", "ca.note", "sev.MINOR", "sev.MAJOR", "sev.CRITICAL",
  "ctype.DAILY", "ctype.OPENING", "ctype.CLOSING", "ctype.KITCHEN_INSPECTION", "ctype.FOOD_SAFETY_INSPECTION", "ctype.QSC_AUDIT", "ctype.EQUIPMENT_INSPECTION",
  "studio.save", "studio.submit", "studio.approve", "studio.reject", "studio.publish", "studio.status", "studio.upload", "studio.course_title", "common.error", "prac.pass_mark"] as const satisfies readonly MsgKey[];
/** Label bundle for the inspection client components, keyed by message key. */
export const inspectionLabels = (lang: Lang): Record<string, string> => Object.fromEntries(KEYS.map((k) => [k, t(lang, k)]));
