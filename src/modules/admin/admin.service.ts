import { prisma } from "../../common/prisma.ts";
import { ValidationError } from "../../common/AppError.ts";

const PAGE_SIZE = 20;

export async function getAdminOverview() {
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const [
    users,
    staff,
    verifiedUsers,
    newUsers,
    readingPaths,
    activePaths,
    roadmapSteps,
    aiModels,
  ] = await Promise.all([
    prisma.user.count({ where: { isGuest: false } }),
    prisma.user.count({ where: { isStaff: true } }),
    prisma.user.count({ where: { emailVerified: true, isGuest: false } }),
    prisma.user.count({ where: { createdAt: { gte: thirtyDaysAgo }, isGuest: false } }),
    prisma.readingPath.count(),
    prisma.readingPath.count({ where: { status: "active" } }),
    prisma.roadmapStep.count(),
    prisma.aiModel.findMany({ orderBy: { provider: "asc" } }),
  ]);
  return {
    users,
    staff,
    verifiedUsers,
    newUsers,
    readingPaths,
    activePaths,
    roadmapSteps,
    aiModels,
  };
}

export async function getAdminAnalytics() {
  const [paths, totalSteps, completedSteps, generatedSteps] = await Promise.all([
    prisma.readingPath.findMany({
      select: {
        purpose: true,
        level: true,
        totalEstimatedMinutes: true,
        _count: { select: { steps: true } },
        steps: { select: { completedAt: true } },
      },
    }),
    prisma.roadmapStep.count(),
    prisma.roadmapStep.count({ where: { completedAt: { not: null } } }),
    prisma.roadmapStep.count({ where: { content: { not: "" } } }),
  ]);
  const countBy = (field: "purpose" | "level") =>
    Object.entries(
      paths.reduce<Record<string, number>>((counts, path) => {
        const key = path[field];
        counts[key] = (counts[key] ?? 0) + 1;
        return counts;
      }, {}),
    ).map(([label, value]) => ({ label, value }));
  const completedPaths = paths.filter(
    (path) =>
      path._count.steps > 0 &&
      path.steps.filter((step) => step.completedAt).length === path._count.steps,
  ).length;
  return {
    totalSteps,
    completedSteps,
    generatedSteps,
    completedPaths,
    scheduledMinutes: paths.reduce(
      (total, path) => total + path.totalEstimatedMinutes,
      0,
    ),
    completionRate: totalSteps
      ? Math.round((completedSteps / totalSteps) * 100)
      : 0,
    purposes: countBy("purpose"),
    levels: countBy("level"),
  };
}

export async function listAdminContent({
  page,
  search,
}: {
  page: number;
  search?: string;
}) {
  const where = {
    content: { not: "" },
    ...(search
      ? {
          OR: [
            { title: { contains: search, mode: "insensitive" as const } },
            {
              readingPath: {
                topic: { contains: search, mode: "insensitive" as const },
              },
            },
            {
              readingPath: {
                user: {
                  email: { contains: search, mode: "insensitive" as const },
                },
              },
            },
          ],
        }
      : {}),
  };
  const [content, total] = await Promise.all([
    prisma.roadmapStep.findMany({
      where,
      select: {
        id: true,
        title: true,
        content: true,
        estimatedMinutes: true,
        completedAt: true,
        createdAt: true,
        readingPath: {
          select: {
            id: true,
            topic: true,
            user: { select: { email: true, displayName: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.roadmapStep.count({ where }),
  ]);
  return {
    content,
    total,
    page,
    pageSize: PAGE_SIZE,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export async function listAdminUsers({
  page,
  search,
  isStaff,
  emailVerified,
  sortBy = "createdAt",
  sortOrder = "desc",
}: {
  page: number;
  search?: string;
  isStaff?: boolean;
  emailVerified?: boolean;
  sortBy?: "createdAt" | "email" | "displayName";
  sortOrder?: "asc" | "desc";
}) {
  const where = {
    isGuest: false,
    ...(search
      ? {
          OR: [
            { email: { contains: search, mode: "insensitive" as const } },
            { displayName: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
    ...(isStaff === undefined ? {} : { isStaff }),
    ...(emailVerified === undefined ? {} : { emailVerified }),
  };
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        displayName: true,
        isStaff: true,
        isAdmin: true,
        emailVerified: true,
        mfaEnabled: true,
        createdAt: true,
        _count: { select: { readingPaths: true } },
      },
      orderBy: { [sortBy]: sortOrder },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.user.count({ where }),
  ]);
  return {
    users,
    total,
    page,
    pageSize: PAGE_SIZE,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export async function setStaffStatus(
  actorId: string,
  userId: string,
  isStaff: boolean,
) {
  if (actorId === userId && !isStaff)
    throw new ValidationError({
      isStaff: ["You cannot remove your own staff access"],
    });
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) throw new ValidationError({ userId: ["User not found"] });
  if (
    target.isStaff &&
    !isStaff &&
    (await prisma.user.count({ where: { isStaff: true } })) <= 1
  ) {
    throw new ValidationError({
      isStaff: ["The final staff account cannot be removed"],
    });
  }
  return prisma.user.update({
    where: { id: userId },
    data: { isStaff },
    select: { id: true, email: true, displayName: true, isStaff: true },
  });
}

export async function listAdminReadingPaths({
  page,
  search,
  status,
  level,
  sortBy = "createdAt",
  sortOrder = "desc",
}: {
  page: number;
  search?: string;
  status?: "active" | "archived";
  level?: "beginner" | "intermediate" | "advanced";
  sortBy?: "createdAt" | "topic" | "level";
  sortOrder?: "asc" | "desc";
}) {
  const where = {
    ...(search
      ? {
          OR: [
            { topic: { contains: search, mode: "insensitive" as const } },
            {
              user: {
                email: { contains: search, mode: "insensitive" as const },
              },
            },
            {
              user: {
                displayName: { contains: search, mode: "insensitive" as const },
              },
            },
          ],
        }
      : {}),
    ...(status ? { status } : {}),
    ...(level ? { level } : {}),
  };
  const [readingPaths, total] = await Promise.all([
    prisma.readingPath.findMany({
      where,
      include: {
        user: { select: { email: true, displayName: true } },
        _count: { select: { steps: true } },
      },
      orderBy: { [sortBy]: sortOrder },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.readingPath.count({ where }),
  ]);
  return {
    readingPaths,
    total,
    page,
    pageSize: PAGE_SIZE,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export function getAdminReadingPath(id: string) {
  return prisma.readingPath.findUnique({
    where: { id },
    include: {
      user: { select: { id: true, email: true, displayName: true } },
      steps: { orderBy: { orderIndex: "asc" } },
    },
  });
}

export async function listSystemLogs({
  page,
  appName,
  severity,
  statusCode,
  userEmail,
  search,
  startDate,
  endDate,
  sortBy = "createdAt",
  sortOrder = "desc",
}: {
  page: number;
  appName?: string;
  severity?: "debug" | "info" | "warning" | "error" | "critical";
  statusCode?: number;
  userEmail?: string;
  search?: string;
  startDate?: Date;
  endDate?: Date;
  sortBy?: "createdAt" | "severity" | "statusCode" | "appName";
  sortOrder?: "asc" | "desc";
}) {
  const where = {
    ...(appName ? { appName } : {}),
    ...(severity ? { severity } : {}),
    ...(statusCode === undefined ? {} : { statusCode }),
    ...(userEmail ? { userEmail: { contains: userEmail, mode: "insensitive" as const } } : {}),
    ...(startDate || endDate
      ? {
          createdAt: {
            ...(startDate ? { gte: startDate } : {}),
            ...(endDate ? { lte: endDate } : {}),
          },
        }
      : {}),
    ...(search
      ? {
          OR: [
            { description: { contains: search, mode: "insensitive" as const } },
            { action: { contains: search, mode: "insensitive" as const } },
            { userEmail: { contains: search, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };
  const [logs, total] = await Promise.all([
    prisma.systemLog.findMany({
      where,
      orderBy: { [sortBy]: sortOrder },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.systemLog.count({ where }),
  ]);
  return {
    logs,
    total,
    page,
    pageSize: PAGE_SIZE,
    pages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
  };
}

export function getSystemLog(id: string) {
  return prisma.systemLog.findUnique({ where: { id } });
}

export async function getSystemLogStats({ days = 7, appName }: { days?: number; appName?: string }) {
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const where = { createdAt: { gte: since }, ...(appName ? { appName } : {}) };

  const [total, bySeverityRaw, byAppRaw, clientErrors, serverErrors, logs] = await Promise.all([
    prisma.systemLog.count({ where }),
    prisma.systemLog.groupBy({ by: ["severity"], where, _count: { _all: true } }),
    prisma.systemLog.groupBy({ by: ["appName"], where, _count: { _all: true } }),
    prisma.systemLog.count({ where: { ...where, statusCode: { gte: 400, lt: 500 } } }),
    prisma.systemLog.count({ where: { ...where, statusCode: { gte: 500 } } }),
    prisma.systemLog.findMany({ where, select: { createdAt: true } }),
  ]);

  const bySeverity: Record<string, number> = {
    debug: 0,
    info: 0,
    warning: 0,
    error: 0,
    critical: 0,
  };
  for (const row of bySeverityRaw) bySeverity[row.severity] = row._count._all;
  const byApp = Object.fromEntries(byAppRaw.map((row) => [row.appName, row._count._all]));

  const dailyCounts = new Map<string, number>();
  for (const log of logs) {
    const day = log.createdAt.toISOString().slice(0, 10);
    dailyCounts.set(day, (dailyCounts.get(day) ?? 0) + 1);
  }
  const daily = [...dailyCounts.entries()]
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));

  return {
    periodDays: days,
    total,
    errorRate: total ? Math.round(((clientErrors + serverErrors) / total) * 100) : 0,
    clientErrors,
    serverErrors,
    bySeverity,
    byApp,
    daily,
  };
}
