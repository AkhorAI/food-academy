import { notFound, redirect } from "next/navigation";
import { requirePage } from "../../../../lib/page.ts";
import { getLesson } from "../../../../modules/learning/learning-service.ts";
import { AppError } from "../../../../lib/errors.ts";
import { prisma } from "../../../../lib/db.ts";
import { LessonPlayer } from "../../../../components/lesson-player.tsx";

export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { ctx, t } = await requirePage("learn");
  const les = await getLesson(ctx, id).catch(async (e) => {
    if (e instanceof AppError && e.code === "lesson_locked") { const l = await prisma.lesson.findUnique({ where: { id }, include: { module: true } }); redirect(l ? `/learn/courses/${l.module.courseId}` : "/learn"); }
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  });
  const p = await prisma.lessonProgress.findUnique({ where: { userId_lessonId: { userId: ctx.user.id, lessonId: id } }, select: { secondsSpent: true } });
  const l = { error: t("common.error"), fallback: t("learn.fallback_note"), reveal: t("learn.reveal"), completed: t("learn.completed"), courseDone: t("learn.course_done"),
    next: t("learn.next"), back: t("learn.back"), completeBtn: t("learn.complete_btn") };
  return (
    <>
      <h1 className="text-2xl font-bold">{les.title}</h1>
      <LessonPlayer lessonId={les.id} courseId={les.courseId} blocks={les.blocks} minSeconds={les.minSeconds} initialSeconds={p?.secondsSpent ?? 0}
        completed={les.state === "COMPLETED"} nextLessonId={les.nextLessonId} usedFallback={les.usedFallback} csrf={ctx.csrf} l={l} />
    </>
  );
}
