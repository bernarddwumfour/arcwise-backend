import { faker } from "@faker-js/faker";
import bcrypt from "bcryptjs";
import { prisma } from "../../../common/prisma.ts";
import { issueTokenPair } from "../../../common/jwt.ts";

export async function resetDb() {
  await prisma.verificationToken.deleteMany();
  await prisma.user.deleteMany();
}

export async function createTestUser(overrides: Partial<{ email: string; password: string; displayName: string; emailVerified: boolean }> = {}) {
  const password = overrides.password ?? "Sup3r$ecret";
  const passwordHash = await bcrypt.hash(password, 4); // low cost factor — tests only
  const user = await prisma.user.create({
    data: {
      email: overrides.email ?? faker.internet.email().toLowerCase(),
      passwordHash,
      displayName: overrides.displayName ?? faker.person.fullName(),
      emailVerified: overrides.emailVerified ?? false,
    },
  });
  return { user, password };
}

export async function issueTestAccessToken(userId: string, tokenVersion = 0) {
  return issueTokenPair(userId, tokenVersion).accessToken;
}

export async function issueTestRefreshToken(userId: string, tokenVersion = 0) {
  return issueTokenPair(userId, tokenVersion).refreshToken;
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
