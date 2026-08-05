import { prisma } from "../../../common/prisma.ts";
import type { Prisma } from "../../../../generated/prisma/client.ts";
import { ValidationError } from "../../../common/AppError.ts";

export async function updateProfile(
  userId: string,
  data: { displayName?: string; timezone?: string; generalDailyReadingMinutes?: number; generalReadingDays?: string[] }
) {
  if (
    data.generalDailyReadingMinutes !== undefined ||
    data.generalReadingDays !== undefined
  ) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const paths = await prisma.readingPath.findMany({
      where: { userId, status: "active" },
      select: { id: true, topic: true, readingDays: true, minutesPerReadingDay: true },
    });
    const allowedDays = data.generalReadingDays ?? user.generalReadingDays;
    const pathOutsideSchedule = paths.find((path) =>
      path.readingDays.some((day) => !allowedDays.includes(day)),
    );
    if (pathOutsideSchedule)
      throw new ValidationError({
        generalReadingDays: [
          `"${pathOutsideSchedule.topic}" uses a day you are trying to remove. Update that path first.`,
        ],
      });
    const usedByDay = new Map<string, number>();
    for (const path of paths)
      for (const day of path.readingDays)
        usedByDay.set(day, (usedByDay.get(day) ?? 0) + path.minutesPerReadingDay);
    const limit = data.generalDailyReadingMinutes ?? user.generalDailyReadingMinutes;
    const overbooked = [...usedByDay.entries()].find(([, used]) => used > limit);
    if (overbooked)
      throw new ValidationError({
        generalDailyReadingMinutes: [
          `${overbooked[0]} already has ${overbooked[1]} minutes allocated across ${paths
            .filter((path) => path.readingDays.includes(overbooked[0]))
            .map((path) => `"${path.topic}"`)
            .join(", ")}. Update those paths first.`,
        ],
      });
  }
  return prisma.user.update({ where: { id: userId }, data });
}

export async function updateAvatarConfig(userId: string, avatarConfig: Record<string, string>) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  const existing = (user.avatarConfig as Record<string, string>) ?? {};
  return prisma.user.update({
    where: { id: userId },
    data: { avatarConfig: { ...existing, ...avatarConfig } as Prisma.InputJsonValue },
  });
}

export function resetAvatarConfig(userId: string) {
  return prisma.user.update({ where: { id: userId }, data: { avatarConfig: {} } });
}
