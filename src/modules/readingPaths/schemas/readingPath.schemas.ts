import { z } from "zod";
import { ValidationError, ProviderError } from "../../../common/AppError.ts";
import type {
  ReadingPath,
  RoadmapStep,
} from "../../../../generated/prisma/client.ts";

const readingDaySchema = z.enum([
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
]);

const createReadingPathSchema = z.object({
  topic: z
    .string()
    .trim()
    .min(3, "Tell us a bit more about what you want to read about")
    .max(200, "Keep the topic under 200 characters"),
  purpose: z.enum(["academics", "career_growth", "research", "personal"]),
  level: z.enum(["beginner", "intermediate", "advanced"]),
  wantSummaries: z.boolean().default(false),
  wantFlashcards: z.boolean().default(false),
  wantQuizzes: z.boolean().default(false),
  readingDays: z
    .array(readingDaySchema)
    .min(1)
    .max(7)
    .default(["monday", "tuesday", "wednesday", "thursday", "friday"]),
  minutesPerReadingDay: z.number().int().min(15).max(480).default(60),
});

const updateReadingScheduleSchema = z.object({
  readingDays: z.array(readingDaySchema).min(1).max(7),
  minutesPerReadingDay: z.number().int().min(15).max(480),
});

export function validateCreateReadingPath(data: unknown) {
  const result = createReadingPathSchema.safeParse(data);
  if (!result.success) {
    const errors: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      const field = issue.path.join(".") || "_root";
      (errors[field] ??= []).push(issue.message);
    }
    throw new ValidationError(errors);
  }
  return result.data;
}

export function validateUpdateReadingSchedule(data: unknown) {
  const result = updateReadingScheduleSchema.safeParse(data);
  if (!result.success) {
    const errors: Record<string, string[]> = {};
    for (const issue of result.error.issues) {
      const field = issue.path.join(".") || "_root";
      (errors[field] ??= []).push(issue.message);
    }
    throw new ValidationError(errors);
  }
  return result.data;
}

// --- Claude response validation ---
// Doubles as the `schema` callback passed into claudeClient.generateStructured
// — a malformed AI response is treated identically to a provider failure.
const roadmapStepSchema = z.object({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().min(1).max(600),
});
const roadmapStepsSchema = z.array(roadmapStepSchema).min(5).max(10);

export function validateRoadmapSteps(raw: unknown): {
  title: string;
  description: string;
}[] {
  const result = roadmapStepsSchema.safeParse(raw);
  if (!result.success) {
    throw new ProviderError("AI returned an unexpected roadmap format");
  }
  return result.data;
}

const lessonContentSchema = z.object({
  content: z
    .string()
    .trim()
    .min(500)
    .max(30000)
    .refine(
      (content) => {
        // Disallowed fence *languages* (```mermaid, ```html, ...) are
        // checked against the full content — a fenced block opened with one
        // of these is never legitimate here, regardless of what's inside it.
        const disallowedFenceLanguage = /```\s*(?:mermaid|plantuml|graphviz|dot|svg|html|latex|tex)\b/i;
        if (disallowedFenceLanguage.test(content)) return false;

        // Everything else — raw HTML tags, image Markdown, math blocks — is
        // only disallowed in prose. A lesson about HTML/frontend topics
        // legitimately needs to show tags like <div> or <button> as *code
        // examples*, inside a plain (or e.g. ```jsx) fenced block; stripping
        // fenced-block contents before testing avoids rejecting exactly the
        // kind of teaching content this validator exists to allow through.
        const prose = content.replace(/```[\s\S]*?```/g, " ");

        // Deliberately a curated tag-name list, not a catch-all like
        // /<\s*\/?\s*[a-z][^>]*>/ — that pattern also matches innocuous
        // generic-type syntax that's common in code/math content for a
        // topic like distributed systems (e.g. "Map<String, Node>",
        // "responses < majority", "N > 2f"), causing real lesson content
        // to be rejected as if it were HTML. Single-letter tag names (a, b,
        // i, p, u) are deliberately excluded from this list even though
        // they're real HTML tags — they collide too often with ordinary
        // prose/math ("a certain value", "p < 0.05") and aren't a
        // meaningful safety risk on their own (bold/italic already have a
        // proper Markdown syntax, so an LLM has no reason to reach for
        // literal <b>/<i> tags instead).
        const htmlTagNames =
          "div|span|img|script|style|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6]|br|hr|iframe|svg|canvas|video|audio|figure|picture|button|input|form|label|section|article|header|footer|nav|aside|main|strong|em";
        const unsupportedProsePatterns = [
          /!\[[^\]]*\]\([^)]*\)/,
          new RegExp(`<\\s*/?\\s*(?:${htmlTagNames})(?:[\\s/>][^>]*)?>`, "i"),
          /\$\$[\s\S]*?\$\$/,
          /\\begin\{(?:tikzpicture|equation|align|matrix|array)\}/i,
        ];
        return !unsupportedProsePatterns.some((pattern) => pattern.test(prose));
      },
      { message: "Lesson content contains unsupported non-Markdown elements" },
    ),
});

export function validateLessonContent(raw: unknown): { content: string } {
  const result = lessonContentSchema.safeParse(raw);
  if (!result.success)
    throw new ProviderError("AI returned unexpected lesson content");
  return result.data;
}

const summarySchema = z.object({
  summary: z.string().trim().min(60).max(900),
});

export function validateSummary(raw: unknown): { summary: string } {
  const result = summarySchema.safeParse(raw);
  if (!result.success)
    throw new ProviderError("AI returned an unexpected summary format");
  return result.data;
}

// --- serialization ---
export function serializeRoadmapStep(
  step: Pick<
    RoadmapStep,
    | "id"
    | "orderIndex"
    | "title"
    | "description"
    | "content"
    | "summary"
    | "estimatedMinutes"
    | "completedAt"
  >,
  { isGuest = false }: { isGuest?: boolean } = {},
) {
  return {
    id: step.id,
    orderIndex: step.orderIndex,
    title: step.title,
    description: step.description,
    hasContent: step.content.trim().length > 0,
    hasSummary: step.summary.trim().length > 0,
    estimatedMinutes: step.estimatedMinutes,
    completedAt: step.completedAt?.toISOString() ?? null,
    isLocked: isGuest && step.orderIndex > 0,
  };
}

export function serializeLessonContent(step: RoadmapStep) {
  return { ...serializeRoadmapStep(step), content: step.content };
}

export function serializeLessonSummary(step: RoadmapStep) {
  return { ...serializeRoadmapStep(step), summary: step.summary };
}

export function serializeReadingPath(
  path: ReadingPath & { steps: RoadmapStep[] },
  { isGuest = false }: { isGuest?: boolean } = {},
) {
  return {
    id: path.id,
    topic: path.topic,
    purpose: path.purpose,
    level: path.level,
    wantSummaries: path.wantSummaries,
    wantFlashcards: path.wantFlashcards,
    wantQuizzes: path.wantQuizzes,
    readingDaysPerWeek: path.readingDaysPerWeek,
    readingDays: path.readingDays,
    minutesPerReadingDay: path.minutesPerReadingDay,
    totalEstimatedMinutes: path.totalEstimatedMinutes,
    estimatedCompletionDate:
      path.estimatedCompletionDate?.toISOString() ?? null,
    status: path.status,
    steps: path.steps.map((step) => serializeRoadmapStep(step, { isGuest })),
    createdAt: path.createdAt.toISOString(),
    updatedAt: path.updatedAt.toISOString(),
  };
}

export function serializeReadingPathListItem(
  path: ReadingPath & {
    _count: { steps: number };
    steps: { completedAt: Date | null; estimatedMinutes: number }[];
  },
) {
  const completedSteps = path.steps.filter((step) => step.completedAt);
  return {
    id: path.id,
    topic: path.topic,
    purpose: path.purpose,
    level: path.level,
    status: path.status,
    stepCount: path._count.steps,
    completedStepCount: completedSteps.length,
    completedMinutes: completedSteps.reduce(
      (total, step) => total + step.estimatedMinutes,
      0,
    ),
    isCompleted:
      path._count.steps > 0 && completedSteps.length === path._count.steps,
    readingDaysPerWeek: path.readingDaysPerWeek,
    readingDays: path.readingDays,
    minutesPerReadingDay: path.minutesPerReadingDay,
    totalEstimatedMinutes: path.totalEstimatedMinutes,
    estimatedCompletionDate:
      path.estimatedCompletionDate?.toISOString() ?? null,
    createdAt: path.createdAt.toISOString(),
  };
}
