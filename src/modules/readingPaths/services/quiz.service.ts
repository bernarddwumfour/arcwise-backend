import { prisma } from "../../../common/prisma.ts";
import { getActiveAiClient } from "../../../common/integrations/ai/registry.ts";
import { validateQuizQuestions } from "../schemas/quiz.schemas.ts";
import { PURPOSE_COPY, LEVEL_COPY, assertLessonUnlocked } from "./readingPath.service.ts";
import type { RoadmapStep, ReadingPath } from "../../../../generated/prisma/client.ts";

const QUIZ_SYSTEM_PROMPT = `You are an expert assessment writer. Respond with ONLY a valid JSON array, without markdown fences or surrounding commentary. Create 4 to 6 multiple-choice questions that test understanding of the supplied lesson content and nothing outside it. Every question must contain exactly four fields: "question" (the prompt), "options" (an array of exactly 4 answer strings), "correctOptionIndex" (the 0-based index of the correct entry in "options"), and "explanation" (1 to 2 sentences explaining why that answer is correct). Distractors must be plausible to someone who skimmed the lesson but clearly wrong to someone who read it carefully.`;

function buildQuizPrompt(
  step: RoadmapStep & { readingPath: ReadingPath },
  existingQuestions: { question: string }[],
) {
  const alreadyCovered =
    existingQuestions.length > 0
      ? `\n\nThe learner already has these questions — write NEW questions that test different facts or angles, not close paraphrases of these:\n${existingQuestions.map((q) => `- ${q.question}`).join("\n")}\n`
      : "";
  return `Write a quiz for lesson ${step.orderIndex + 1}, "${step.title}", from a reading path about "${step.readingPath.topic}" for a ${LEVEL_COPY[step.readingPath.level]}. Learning outcome: ${step.description}.

Lesson content:
"""
${step.content}
"""
${alreadyCovered}
Return a JSON array of 4 to 6 multiple-choice questions drawn only from the lesson content above, each of the form {"question": "...", "options": ["...","...","...","..."], "correctOptionIndex": 0, "explanation": "..."}. Respond with ONLY the JSON array — no markdown fences, no surrounding text.`;
}

export async function generateStepQuiz({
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
  if (!step.readingPath.wantQuizzes)
    throw new Error("Quizzes are not enabled for this reading path");
  if (!step.content.trim())
    throw new Error("Lesson content isn't ready yet");

  // Every call generates and appends a fresh batch — this is the "generate
  // more" entry point, not a one-shot. Existing questions are fed into the
  // prompt so the new batch doesn't just re-test the same facts, and new
  // orderIndex values continue on from the existing ones.
  const existing = await prisma.quizQuestion.findMany({
    where: { roadmapStepId: stepId },
    orderBy: { orderIndex: "asc" },
  });
  const nextOrderIndex = existing.length;

  const client = await getActiveAiClient();
  const questions = await client.generateStructured({
    system: QUIZ_SYSTEM_PROMPT,
    prompt: buildQuizPrompt(step, existing),
    schema: validateQuizQuestions,
    maxOutputTokens: 3000,
  });

  await prisma.quizQuestion.createMany({
    data: questions.map((question, index) => ({
      roadmapStepId: stepId,
      orderIndex: nextOrderIndex + index,
      question: question.question,
      options: question.options,
      correctOptionIndex: question.correctOptionIndex,
      explanation: question.explanation,
    })),
  });

  return prisma.quizQuestion.findMany({
    where: { roadmapStepId: stepId },
    orderBy: { orderIndex: "asc" },
  });
}
