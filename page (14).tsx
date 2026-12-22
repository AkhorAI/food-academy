import Link from "next/link";
import { requirePage } from "../../../lib/page.ts";
import { listQuizzes } from "../../../modules/quiz/quiz-service.ts";
import { listCourses } from "../../../modules/content/content-service.ts";
import { can } from "../../../lib/rbac/permissions.ts";
import { QuizCreate } from "../../../components/question-editor.tsx";
import { studioLabels } from "../../../lib/i18n/studio-labels.ts";

export const dynamic = "force-dynamic";
export default async function Page() {
  const { ctx, lang, t } = await requirePage("studio");
  const [quizzes, courses] = await Promise.all([listQuizzes(ctx), listCourses(ctx)]);
  const mine = courses.filter((c) => can(ctx.grants, "quiz:manage", { countryId: c.countryId }));
  return (<><h1 className="text-2xl font-bold">{t("studio.quizzes")}</h1>
    {mine.length > 0 && <QuizCreate l={studioLabels(lang)} csrf={ctx.csrf} courses={mine.map((c) => ({ id: c.id, label: c.translations.find((x) => x.lang === c.fallbackLang)?.title ?? c.slug }))} />}
    {quizzes.length === 0 ? <p className="text-[var(--muted)]">{t("studio.empty")}</p> : <ul className="divide-y divide-[var(--line)] rounded-xl border border-[var(--line)] bg-[var(--card)]">
      {quizzes.map((z) => <li key={z.id}><Link className="flex justify-between p-3 hover:bg-[var(--hover)]" href={`/studio/quizzes/${z.id}`}><span>{z.code} <span className="text-xs text-[var(--muted)]">{z.course?.slug}</span></span><span className="text-xs text-[var(--muted)]">{z._count.questions} · {z.status}</span></Link></li>)}</ul>}</>);
}
