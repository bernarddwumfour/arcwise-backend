import { prisma } from "../../../common/prisma.ts";
import { apiKeyForProvider } from "../../../common/integrations/ai/registry.ts";

export async function activateAiModel(id: string) {
  const target = await prisma.aiModel.findUnique({ where: { id } });
  if (!target) throw new Error("AI model not found");

  if (!apiKeyForProvider(target.provider)) {
    throw new Error(`No API key configured for ${target.provider}`);
  }

  return prisma.$transaction(async (tx) => {
    await tx.aiModel.updateMany({ where: { isActive: true, NOT: { id } }, data: { isActive: false } });
    return tx.aiModel.update({ where: { id }, data: { isActive: true } });
  });
}
