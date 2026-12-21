import type { Lang } from "./config.ts";
import { t } from "./messages.ts";

/** Label bundle for the studio client components. */
export const studioLabels = (lang: Lang): Record<string, string> => ({
  error: t(lang, "common.error"), slug: t(lang, "studio.slug"), courseTitle: t(lang, "studio.course_title"), create: t(lang, "studio.create"),
  status: t(lang, "studio.status"), publish: t(lang, "studio.publish"), addModule: t(lang, "studio.add_module"), addLesson: t(lang, "studio.add_lesson"),
  save: t(lang, "studio.save"), submit: t(lang, "studio.submit"), approve: t(lang, "studio.approve"), reject: t(lang, "studio.reject"),
  newVersion: t(lang, "studio.new_version"), reviewed: t(lang, "studio.reviewed"), note: t(lang, "studio.note"), copyStructure: t(lang, "studio.copy_structure"),
  upload: t(lang, "studio.upload"), readOnly: t(lang, "studio.read_only"), sequential: t(lang, "studio.sequential"),
  qText: t(lang, "studio.q_text"), qOption: t(lang, "studio.q_option"), qCorrect: t(lang, "studio.q_correct"), qExplain: t(lang, "studio.q_explain"), qAdd: t(lang, "studio.q_add_option"),
  type: t(lang, "std.type"), ack: t(lang, "std.ack"), effectiveDate: t(lang, "std.effective_date"),
  employee: t(lang, "prac.employee"), template: t(lang, "prac.template"), assign: t(lang, "prac.assign"), score: t(lang, "prac.score"), critical: t(lang, "prac.critical"), photo: t(lang, "prac.photo"),
  comment: t(lang, "prac.comment"), submitEval: t(lang, "prac.submit_eval"), pracApprove: t(lang, "prac.approve"), sendBack: t(lang, "prac.send_back"), retrain: t(lang, "prac.retrain"), passMark: t(lang, "prac.pass_mark"),
  approveStep: t(lang, "studio.approve"),
  "type.SOP": t(lang, "type.SOP"), "type.QSC": t(lang, "type.QSC"), "type.FOOD_SAFETY": t(lang, "type.FOOD_SAFETY"), "type.CLEANING": t(lang, "type.CLEANING"), "type.PRODUCT_PREPARATION": t(lang, "type.PRODUCT_PREPARATION"), "type.SERVICE": t(lang, "type.SERVICE"), "type.EQUIPMENT": t(lang, "type.EQUIPMENT"),
  qPick: t(lang, "studio.q_pick"), qCount: t(lang, "studio.q_count"), qMax: t(lang, "studio.q_max"), passScore: t(lang, "quiz.pass_score"), timeLimit: t(lang, "quiz.time_limit"),
});
