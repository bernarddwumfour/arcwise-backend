import { prisma } from "../../../common/prisma.ts";
import { getActiveAiClient } from "../../../common/integrations/ai/registry.ts";
import { validateSummary } from "../schemas/readingPath.schemas.ts";
import { PURPOSE_COPY, LEVEL_COPY, assertLessonUnlocked } from "./readingPath.service.ts";
import type { RoadmapStep, ReadingPath } from "../../../../generated/prisma/client.ts";

const SUMMARY_SYSTEM_PROMPT = `You are an expert study coach. Respond with ONLY a valid JSON object, without markdown fences or surrounding commentary, containing one field named "summary". Write a concise plain-prose recap (3 to 5 sentences, no headings, no bullet lists, no markdown formatting) of a lesson the learner just finished, covering only ideas that appear in the supplied lesson content. Do not introduce facts that aren't in the lesson.`;

function buildSummaryPrompt(step: RoadmapStep & { readingPath: ReadingPath }) {
  return `Summarize lesson ${step.orderIndex + 1}, "${step.title}", from a reading path about "${step.readingPath.topic}" for a ${LEVEL_COPY[step.readingPath.level]} reading ${PURPOSE_COPY[step.readingPath.purpose]}. Learning outcome: ${step.description}.

Lesson content:
"""
${step.content}
"""

Return ONLY a JSON object of the form {"summary": "..."}. Write 3 to 5 plain-prose sentences recapping the key ideas above as a quick refresher for someone who just finished reading. No headings, lists, or markdown formatting.`;
}

export async function generateStepSummary({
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
  if (!step.readingPath.wantSummaries)
    throw new Error("Summaries are not enabled for this reading path");
  if (!step.content.trim())
    throw new Error("Lesson content isn't ready yet");
  if (step.summary.trim()) return step;

  const client = await getActiveAiClient();
  const generated = await client.generateStructured({
    system: SUMMARY_SYSTEM_PROMPT,
    prompt: buildSummaryPrompt(step),
    schema: validateSummary,
    maxOutputTokens: 700,
  });

  return prisma.roadmapStep.update({
    where: { id: step.id },
    data: { summary: generated.summary },
  });
}
