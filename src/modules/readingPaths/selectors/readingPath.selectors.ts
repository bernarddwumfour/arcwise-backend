// Read-only database queries. No mutations. No business logic.
import { prisma } from "../../../common/prisma.ts";

export function listReadingPathsForUser(userId: string) {
  return prisma.readingPath.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    include: {
      _count: { select: { steps: true } },
      steps: { select: { completedAt: true, estimatedMinutes: true } },
    },
  });
}

export function getReadingPathForUser(id: string, userId: string) {
  return prisma.readingPath.findFirst({
    where: { id, userId },
    include: { steps: { orderBy: { orderIndex: "asc" } } },
  });
}
