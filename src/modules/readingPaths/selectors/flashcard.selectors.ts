// Read-only database queries. No mutations. No business logic.
import { prisma } from "../../../common/prisma.ts";

export function listFlashcardsForPath(pathId: string, userId: string) {
  return prisma.flashcard.findMany({
    where: { roadmapStep: { readingPathId: pathId, readingPath: { userId } } },
    include: { roadmapStep: { select: { id: true, title: true, orderIndex: true } } },
    orderBy: [{ nextReviewAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }],
  });
}
