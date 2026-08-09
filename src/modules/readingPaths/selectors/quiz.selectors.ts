// Read-only database queries. No mutations. No business logic.
import { prisma } from "../../../common/prisma.ts";

export async function listQuizQuestionsForPath(pathId: string, userId: string) {
  const questions = await prisma.quizQuestion.findMany({
    where: { roadmapStep: { readingPathId: pathId, readingPath: { userId } } },
    include: { roadmapStep: { select: { id: true, title: true, orderIndex: true } } },
  });
  // orderIndex is scoped per lesson (resets to 0 for each), so sort by the
  // lesson's own order first, then question order within that lesson.
  return questions.sort(
    (a, b) => a.roadmapStep.orderIndex - b.roadmapStep.orderIndex || a.orderIndex - b.orderIndex,
  );
}
