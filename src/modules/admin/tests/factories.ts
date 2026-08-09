import { faker } from "@faker-js/faker";
import bcrypt from "bcryptjs";
import { prisma } from "../../../common/prisma.ts";
import { issueTokenPair } from "../../../common/jwt.ts";

export async function resetDb() {
  await prisma.systemLog.deleteMany();
  await prisma.roadmapStep.deleteMany();
  await prisma.readingPath.deleteMany();
  await prisma.aiModel.deleteMany();
  await prisma.verificationToken.deleteMany();
  await prisma.user.deleteMany();
}

export async function createTestUser(
  overrides: Partial<{ email: string; password: string; displayName: string; isStaff: boolean; isAdmin: boolean }> = {}
) {
  const password = overrides.password ?? "Sup3r$ecret";
  const passwordHash = await bcrypt.hash(password, 4); // low cost factor — tests only
  const user = await prisma.user.create({
    data: {
      email: overrides.email ?? faker.internet.email().toLowerCase(),
      passwordHash,
      displayName: overrides.displayName ?? faker.person.fullName(),
      emailVerified: true,
      isStaff: overrides.isStaff ?? false,
      isAdmin: overrides.isAdmin ?? false,
    },
  });
  return { user, password };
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

export async function createTestReadingPath(userId: string, overrides: Partial<{ topic: string; stepCount: number }> = {}) {
  const readingPath = await prisma.readingPath.create({
    data: {
      userId,
      topic: overrides.topic ?? faker.lorem.words(3),
      purpose: "personal",
      level: "beginner",
    },
  });
  const stepCount = overrides.stepCount ?? 3;
  await prisma.roadmapStep.createMany({
    data: Array.from({ length: stepCount }, (_, i) => ({
      readingPathId: readingPath.id,
      orderIndex: i,
      title: faker.lorem.words(4),
      description: faker.lorem.sentences(2),
    })),
  });
  return readingPath;
}
