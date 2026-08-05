import { prisma } from "../../../common/prisma.ts";
import type { VerificationTokenType } from "../../../../generated/prisma/client.ts";

export function getUserByEmail(email: string) {
  return prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
}

export function getUserById(id: string) {
  return prisma.user.findUnique({ where: { id } });
}

export function getValidVerificationToken(token: string, type: VerificationTokenType) {
  return prisma.verificationToken.findFirst({
    where: { token, type, isUsed: false, expiresAt: { gt: new Date() } },
  });
}
