import { prisma } from "../../../common/prisma.ts";
import { getActiveAiClient } from "../../../common/integrations/ai/registry.ts";
import { ValidationError } from "../../../common/AppError.ts";
import {
  validateLessonContent,
  validateRoadmapSteps,
} from "../schemas/readingPath.schemas.ts";
import type {
  ReadingPathPurpose,
  ReadingPathLevel,
} from "../../../../generated/prisma/enums.ts";

const SYSTEM_PROMPT = `You are an expert curriculum designer. Respond with ONLY a valid JSON array, without markdown fences or surrounding commentary. Create 5 to 10 roadmap lessons ordered from foundational to advanced. Every lesson must contain: "title" (max 8 words) and "description" (1-3 sentences). This is a roadmap only; do not generate lesson content.`;

const LESSON_MARKDOWN_RULES = `The output must be plain GitHub-Flavored Markdown that our React Markdown renderer can display without any custom plugins. You may use only headings, paragraphs, bold or italic emphasis, ordered and unordered lists, blockquotes, Markdown tables, normal links, inline code, and fenced code blocks containing textual source code. Never produce or request images, image Markdown, Mermaid, PlantUML, Graphviz, flowcharts, diagrams, charts, SVG, HTML, JSX, XML, Canvas, LaTeX, TeX, mathematical display blocks, embedded media, iframes, or visualizations of any kind. Do not simulate diagrams with ASCII art or box-drawing characters. When a concept is normally visual, explain it with prose, a list, or a Markdown table instead.`;

export const PURPOSE_COPY: Record<ReadingPathPurpose, string> = {
  academics: "for academic study",
  career_growth: "to grow their career",
  research: "for a research project",
  personal: "out of personal interest",
};

export const LEVEL_COPY: Record<ReadingPathLevel, string> = {
  beginner: "a complete beginner",
  intermediate: "already has intermediate familiarity",
  advanced: "an advanced reader",
};

// Guests get the roadmap and lesson 1 in full; every other lesson requires
// signing up. Thrown as a plain Error (matching the existing domain-error
// idiom in summary/flashcard/quiz services) and mapped to 400 by callers —
// never 403, since SecurityAxios treats 403 like an expired session and
// wipes the guest's only credential.
export function assertLessonUnlocked(isGuest: boolean, orderIndex: number) {
  if (isGuest && orderIndex > 0) throw new Error("Sign up to unlock this lesson");
}

const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

function completionDateForSessions(readingDays: string[], sessions: number) {
  const selectedJsDays = new Set(
    readingDays.map((day) => (WEEKDAYS.indexOf(day as (typeof WEEKDAYS)[number]) + 1) % 7),
  );
  const date = new Date();
  let remaining = sessions;
  while (remaining > 0) {
    date.setUTCDate(date.getUTCDate() + 1);
    if (selectedJsDays.has(date.getUTCDay())) remaining -= 1;
  }
  return date;
}

async function assertReadingCapacity({
  userId,
  readingDays,
  minutesPerReadingDay,
  excludePathId,
}: {
  userId: string;
  readingDays: string[];
  minutesPerReadingDay: number;
  excludePathId?: string;
}) {
  const [user, paths] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: { generalDailyReadingMinutes: true, generalReadingDays: true },
    }),
    prisma.readingPath.findMany({
      where: {
        userId,
        status: "active",
        ...(excludePathId ? { id: { not: excludePathId } } : {}),
      },
      select: { readingDays: true, minutesPerReadingDay: true },
    }),
  ]);
  for (const day of readingDays) {
    if (!user.generalReadingDays.includes(day))
      throw new ValidationError({
        readingDays: [`${day} is not enabled in your general reading schedule`],
      });
    const allocated = paths
      .filter((path) => path.readingDays.includes(day))
      .reduce((sum, path) => sum + path.minutesPerReadingDay, 0);
    if (allocated + minutesPerReadingDay > user.generalDailyReadingMinutes)
      throw new ValidationError({
        readingDays: [
          `${day} has only ${Math.max(0, user.generalDailyReadingMinutes - allocated)} minutes remaining`,
        ],
      });
  }
}

function buildPrompt({
  topic,
  purpose,
  level,
}: {
  topic: string;
  purpose: ReadingPathPurpose;
  level: ReadingPathLevel;
}) {
  return `Design a reading roadmap for someone learning about "${topic}".
They are reading ${PURPOSE_COPY[purpose]}, and they are ${LEVEL_COPY[level]} with this topic.

Return a JSON array of 5 to 10 ordered lessons. Each lesson must include:
- "title": a short (max 8 words) milestone name
- "description": 1-3 sentences explaining the learning outcome

Order steps from foundational to advanced. Respond with ONLY the JSON array — no markdown fences, no surrounding text.`;
}

export async function createReadingPath({
  userId,
  topic,
  purpose,
  level,
  wantSummaries,
  wantFlashcards,
  wantQuizzes,
  readingDays,
  minutesPerReadingDay,
}: {
  userId: string;
  topic: string;
  purpose: ReadingPathPurpose;
  level: ReadingPathLevel;
  wantSummaries: boolean;
  wantFlashcards: boolean;
  wantQuizzes: boolean;
  readingDays: string[];
  minutesPerReadingDay: number;
}) {
  await assertReadingCapacity({ userId, readingDays, minutesPerReadingDay });
  // The AI call happens BEFORE the transaction opens — if it throws
  // (ProviderError), nothing has touched the DB yet, no rollback needed.
  const aiClient = await getActiveAiClient();
  const steps = await aiClient.generateStructured({
    system: SYSTEM_PROMPT,
    prompt: buildPrompt({ topic, purpose, level }),
    schema: validateRoadmapSteps,
    maxOutputTokens: 1800,
  });

  const totalEstimatedMinutes = steps.length * minutesPerReadingDay;
  const estimatedCompletionDate = completionDateForSessions(
    readingDays,
    steps.length,
  );

  return prisma.$transaction(async (tx) => {
    const readingPath = await tx.readingPath.create({
      data: {
        userId,
        topic,
        purpose,
        level,
        wantSummaries,
        wantFlashcards,
        wantQuizzes,
        readingDaysPerWeek: readingDays.length,
        readingDays,
        minutesPerReadingDay,
        totalEstimatedMinutes,
        estimatedCompletionDate,
      },
    });

    // createMany doesn't return created rows in Postgres/Prisma, so re-fetch
    // by readingPathId — one extra indexed query, cheaper than N sequential
    // create() round trips for 5-10 rows.
    await tx.roadmapStep.createMany({
      data: steps.map((step, index) => ({
        readingPathId: readingPath.id,
        orderIndex: index,
        title: step.title,
        description: step.description,
        estimatedMinutes: minutesPerReadingDay,
      })),
    });

    const createdSteps = await tx.roadmapStep.findMany({
      where: { readingPathId: readingPath.id },
      orderBy: { orderIndex: "asc" },
    });

    return { ...readingPath, steps: createdSteps };
  });
}

export async function generateRoadmapStepContent({
  userId,
  pathId,
  stepId,
  isGuest = false,
}: {
  userId: string;
  pathId: string;
  stepId: string;
  isGuest?: boolean;
}) {
  const step = await prisma.roadmapStep.findFirst({
    where: { id: stepId, readingPathId: pathId, readingPath: { userId } },
    include: { readingPath: true },
  });
  if (!step) return null;
  assertLessonUnlocked(isGuest, step.orderIndex);
  if (step.content.trim()) return step;
  const siblings = await prisma.roadmapStep.findMany({
    where: { readingPathId: pathId },
    orderBy: { orderIndex: "asc" },
    select: { title: true },
  });
  const client = await getActiveAiClient();
  const generated = await client.generateStructured({
    system: `You are an expert educational writer. Return ONLY a JSON object with one field named "content". Write a focused, self-contained lesson. ${LESSON_MARKDOWN_RULES} Teach directly instead of recommending another source. Size the lesson, examples, reflection, and practice so an average learner can complete everything in the assigned reading session.`,
    prompt: `Write lesson ${step.orderIndex + 1}, "${step.title}", for a ${step.readingPath.level} learner studying "${step.readingPath.topic}" ${PURPOSE_COPY[step.readingPath.purpose]}. Learning outcome: ${step.description}. The learner has exactly ${step.readingPath.minutesPerReadingDay} minutes for this lesson, including reading, examples, reflection, and practice. Roadmap context: ${siblings.map((item) => item.title).join(" → ")}. Avoid duplicating adjacent lessons.`,
    schema: validateLessonContent,
    // Reasoning-capable models (e.g. DeepSeek) spend part of this budget on
    // an internal reasoning_content pass before the visible "content" field.
    // 8000 turned out to still be too tight — re-verified live against the
    // deepseek-v4-flash model with this exact lesson prompt: reasoning alone
    // consumed the full 8000, leaving zero content every time. A direct
    // completions call with max_tokens 24000 used ~11.5k reasoning + ~2.5k
    // content (~14.3k total). 20000 leaves real headroom above that.
    maxOutputTokens: 20000,
  });
  return prisma.roadmapStep.update({
    where: { id: step.id },
    data: { content: generated.content },
  });
}

export async function prepareRoadmapStepContentStream({
  userId,
  pathId,
  stepId,
  isGuest = false,
}: {
  userId: string;
  pathId: string;
  stepId: string;
  isGuest?: boolean;
}) {
  const step = await prisma.roadmapStep.findFirst({
    where: { id: stepId, readingPathId: pathId, readingPath: { userId } },
    include: { readingPath: true },
  });
  if (!step) return null;
  assertLessonUnlocked(isGuest, step.orderIndex);

  if (step.content.trim()) {
    return {
      step,
      chunks: (async function* () {
        yield step.content;
      })(),
      persist: async () => step,
    };
  }

  const siblings = await prisma.roadmapStep.findMany({
    where: { readingPathId: pathId },
    orderBy: { orderIndex: "asc" },
    select: { title: true },
  });
  const client = await getActiveAiClient();
  const chunks = client.streamText({
    system: `You are an expert educational writer. Write a focused, self-contained lesson. ${LESSON_MARKDOWN_RULES} Teach directly instead of recommending another source. Size the lesson, examples, reflection, and practice so an average learner can complete everything in the assigned reading session. Return only the lesson Markdown, with no JSON wrapper and no markdown fence around the whole response.`,
    prompt: `Write lesson ${step.orderIndex + 1}, "${step.title}", for a ${step.readingPath.level} learner studying "${step.readingPath.topic}" ${PURPOSE_COPY[step.readingPath.purpose]}. Learning outcome: ${step.description}. The learner has exactly ${step.readingPath.minutesPerReadingDay} minutes for this lesson, including reading, examples, reflection, and practice. Roadmap context: ${siblings.map((item) => item.title).join(" → ")}. Avoid duplicating adjacent lessons.`,
    // See the non-streaming call above for why this isn't 8000.
    maxOutputTokens: 20000,
  });

  return {
    step,
    chunks,
    persist: async (content: string) => {
      const validated = validateLessonContent({ content });
      return prisma.roadmapStep.update({
        where: { id: step.id },
        data: { content: validated.content },
      });
    },
  };
}

export async function updateReadingPathSchedule({
  userId,
  pathId,
  readingDays,
  minutesPerReadingDay,
}: {
  userId: string;
  pathId: string;
  readingDays: string[];
  minutesPerReadingDay: number;
}) {
  const path = await prisma.readingPath.findFirst({
    where: { id: pathId, userId },
    include: { steps: true },
  });
  if (!path) return null;

  await assertReadingCapacity({
    userId,
    readingDays,
    minutesPerReadingDay,
    excludePathId: path.id,
  });

  const totalEstimatedMinutes = path.steps.length * minutesPerReadingDay;
  const estimatedCompletionDate = completionDateForSessions(
    readingDays,
    path.steps.length,
  );

  return prisma.$transaction(async (tx) => {
    await tx.roadmapStep.updateMany({
      where: { readingPathId: path.id },
      data: { estimatedMinutes: minutesPerReadingDay },
    });
    return tx.readingPath.update({
      where: { id: path.id },
      data: {
        readingDaysPerWeek: readingDays.length,
        readingDays,
        minutesPerReadingDay,
        totalEstimatedMinutes,
        estimatedCompletionDate,
      },
      include: { steps: { orderBy: { orderIndex: "asc" } } },
    });
  });
}

export async function setRoadmapStepCompletion({
  userId,
  pathId,
  stepId,
  completed,
  isGuest = false,
}: {
  userId: string;
  pathId: string;
  stepId: string;
  completed: boolean;
  isGuest?: boolean;
}) {
  const step = await prisma.roadmapStep.findFirst({
    where: { id: stepId, readingPathId: pathId, readingPath: { userId } },
  });
  if (!step) return null;
  assertLessonUnlocked(isGuest, step.orderIndex);
  return prisma.$transaction(async (tx) => {
    const updated = await tx.roadmapStep.update({
      where: { id: stepId },
      data: { completedAt: completed ? new Date() : null },
    });
    if (completed && !step.completedAt) {
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      const today = new Date();
      const todayKey = today.toISOString().slice(0, 10);
      const yesterday = new Date(today);
      yesterday.setUTCDate(yesterday.getUTCDate() - 1);
      const lastKey = user.lastActiveDate?.toISOString().slice(0, 10);
      const currentStreak =
        lastKey === todayKey
          ? user.currentStreak
          : lastKey === yesterday.toISOString().slice(0, 10)
            ? user.currentStreak + 1
            : 1;
      await tx.user.update({
        where: { id: userId },
        data: {
          currentStreak,
          longestStreak: Math.max(user.longestStreak, currentStreak),
          lastActiveDate: today,
        },
      });
    }
    return updated;
  });
}
