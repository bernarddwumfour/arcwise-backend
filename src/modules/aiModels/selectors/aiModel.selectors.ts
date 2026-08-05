// Read-only database queries. No mutations. No business logic.
import { prisma } from "../../../common/prisma.ts";

export function listAiModels() {
  return prisma.aiModel.findMany({ orderBy: { provider: "asc" } });
}
