import { faker } from "@faker-js/faker";
import { prisma } from "../../../common/prisma.ts";
import { issueTokenPair } from "../../../common/jwt.ts";

export async function resetDb() {
  await prisma.flashcard.deleteMany();
  await prisma.quizQuestion.deleteMany();
  await prisma.roadmapStep.deleteMany();
  await prisma.readingPath.deleteMany();
  await prisma.aiModel.deleteMany();
  await prisma.verificationToken.deleteMany();
  await prisma.user.deleteMany();
}

export async function createTestUser(
  overrides: Partial<{ email: string; displayName: string }> = {},
) {
  return prisma.user.create({
    data: {
      email: overrides.email ?? faker.internet.email().toLowerCase(),
      passwordHash: "test-hash",
      displayName: overrides.displayName ?? faker.person.fullName(),
      emailVerified: true,
    },
  });
}

export async function issueTestAccessToken(userId: string, tokenVersion = 0) {
  return issueTokenPair(userId, tokenVersion).accessToken;
}

export async function createTestGuestUser() {
  return prisma.user.create({
    data: {
      email: `guest+${faker.string.uuid()}@myupskill.local`,
      displayName: "Guest Reader",
      passwordHash: null,
      emailVerified: true,
      isGuest: true,
    },
  });
}

export async function createTestReadingPath(
  userId: string,
  overrides: Partial<{
    topic: string;
    stepCount: number;
    content: string;
    wantSummaries: boolean;
    wantFlashcards: boolean;
    wantQuizzes: boolean;
  }> = {},
) {
  const readingPath = await prisma.readingPath.create({
    data: {
      userId,
      topic: overrides.topic ?? faker.lorem.words(3),
      purpose: "personal",
      level: "beginner",
      wantSummaries: overrides.wantSummaries ?? false,
      wantFlashcards: overrides.wantFlashcards ?? false,
      wantQuizzes: overrides.wantQuizzes ?? false,
    },
  });
  const stepCount = overrides.stepCount ?? 5;
  await prisma.roadmapStep.createMany({
    data: Array.from({ length: stepCount }, (_, i) => ({
      readingPathId: readingPath.id,
      orderIndex: i,
      title: faker.lorem.words(4),
      description: faker.lorem.sentences(2),
      content: overrides.content ?? "",
      estimatedMinutes: 20,
    })),
  });
  return readingPath;
}

export async function createTestFlashcard(
  roadmapStepId: string,
  overrides: Partial<{
    front: string;
    back: string;
    nextReviewAt: Date | null;
    reviewCount: number;
  }> = {},
) {
  return prisma.flashcard.create({
    data: {
      roadmapStepId,
      front: overrides.front ?? faker.lorem.sentence(),
      back: overrides.back ?? faker.lorem.sentences(2),
      nextReviewAt: "nextReviewAt" in overrides ? overrides.nextReviewAt : null,
      reviewCount: overrides.reviewCount ?? 0,
    },
  });
}
