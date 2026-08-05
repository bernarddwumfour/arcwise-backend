import { faker } from "@faker-js/faker";
import { prisma } from "../../../common/prisma.ts";
import { issueTokenPair } from "../../../common/jwt.ts";

export async function resetDb() {
  await prisma.roadmapStep.deleteMany();
  await prisma.readingPath.deleteMany();
  await prisma.aiModel.deleteMany();
  await prisma.verificationToken.deleteMany();
  await prisma.user.deleteMany();
}

export async function createTestUser(overrides: Partial<{ email: string; displayName: string; isStaff: boolean }> = {}) {
  return prisma.user.create({
    data: {
      email: overrides.email ?? faker.internet.email().toLowerCase(),
      passwordHash: "test-hash",
      displayName: overrides.displayName ?? faker.person.fullName(),
      emailVerified: true,
      isStaff: overrides.isStaff ?? false,
    },
  });
}

export async function issueTestAccessToken(userId: string, tokenVersion = 0) {
  return issueTokenPair(userId, tokenVersion).accessToken;
}

export async function seedAiModels() {
  const [anthropic, openai, google, deepseek] = await Promise.all([
    prisma.aiModel.create({ data: { provider: "anthropic", modelId: "claude-opus-4-8", label: "Claude Opus 4.8", isActive: true } }),
    prisma.aiModel.create({ data: { provider: "openai", modelId: "gpt-5.5", label: "GPT-5.5", isActive: false } }),
    prisma.aiModel.create({ data: { provider: "google", modelId: "gemini-3-pro", label: "Gemini 3 Pro", isActive: false } }),
    prisma.aiModel.create({ data: { provider: "deepseek", modelId: "deepseek-v4-flash", label: "DeepSeek V4 Flash", isActive: false } }),
  ]);
  return { anthropic, openai, google, deepseek };
}
