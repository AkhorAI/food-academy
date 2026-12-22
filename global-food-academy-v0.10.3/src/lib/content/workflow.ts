import { AppError } from "../errors.ts";

export type ContentStatus = "DRAFT" | "IN_REVIEW" | "APPROVED" | "PUBLISHED" | "ARCHIVED";
export type TStatus = "DRAFT" | "MACHINE" | "REVIEWED" | "APPROVED";
export type Lang = "uz" | "ru" | "ko" | "en" | "tr" | "kk" | "ar";

const EDGES: Record<ContentStatus, ContentStatus[]> = {
  DRAFT: ["IN_REVIEW"],
  IN_REVIEW: ["APPROVED", "DRAFT"],
  APPROVED: ["PUBLISHED", "DRAFT"],
  PUBLISHED: ["ARCHIVED"],
  ARCHIVED: [],
};

/** State machine + four-eyes rule: whoever authored a version cannot approve it. */
export function checkTransition(a: { from: ContentStatus; to: ContentStatus; actorId: string; authorId: string | null }) {
  if (!EDGES[a.from].includes(a.to)) throw new AppError("bad_transition", 409);
  if (a.to === "APPROVED" && a.authorId && a.authorId === a.actorId) throw new AppError("four_eyes", 403);
}

export const isEditable = (s: ContentStatus) => s === "DRAFT";

export function isLearnerVisible(status: TStatus, allowMachine: boolean): boolean {
  return status === "REVIEWED" || status === "APPROVED" || (allowMachine && status === "MACHINE");
}

/** Publishing requires the fallback language to be present and reviewed — learners must always get something. */
export function publishCheck(trs: { lang: Lang; status: TStatus; title: string; blockCount: number }[], fallback: Lang) {
  const fb = trs.find((t) => t.lang === fallback);
  if (!fb || fb.blockCount === 0 || !fb.title.trim()) throw new AppError("fallback_missing", 409);
  if (fb.status !== "REVIEWED" && fb.status !== "APPROVED") throw new AppError("fallback_unreviewed", 409);
}

/** user lang → country default → course fallback → en → first available */
export function resolveContentLang<T extends { lang: Lang; status: TStatus }>(
  trs: T[], o: { userLang: Lang; countryLang?: Lang | null; fallback: Lang; allowMachine: boolean }
): { tr: T; usedFallback: boolean } | null {
  const vis = trs.filter((t) => isLearnerVisible(t.status, o.allowMachine));
  const chain = [o.userLang, o.countryLang, o.fallback, "en" as Lang].filter(Boolean) as Lang[];
  for (let i = 0; i < chain.length; i++) {
    const hit = vis.find((t) => t.lang === chain[i]);
    if (hit) return { tr: hit, usedFallback: i > 0 && chain[i] !== o.userLang };
  }
  return vis[0] ? { tr: vis[0], usedFallback: true } : null;
}
