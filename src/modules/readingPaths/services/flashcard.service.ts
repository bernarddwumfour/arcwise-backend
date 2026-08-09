import { prisma } from "../../../common/prisma.ts";
import { getActiveAiClient } from "../../../common/integrations/ai/registry.ts";
import { validateFlashcards } from "../schemas/flashcard.schemas.ts";
import { PURPOSE_COPY, LEVEL_COPY, assertLessonUnlocked } from "./readingPath.service.ts";
import type { RoadmapStep, ReadingPath } from "../../../../generated/prisma/client.ts";
import type { FlashcardRating } from "../../../../generated/prisma/enums.ts";

const FLASHCARDS_SYSTEM_PROMPT = `You are an expert study coach writing spaced-repetition flashcards. Respond with ONLY a valid JSON array, without markdown fences or surrounding commentary. Create 5 to 8 flashcards that test recall of specific facts, definitions, and distinctions taught in the supplied lesson content — never facts absent from it. Every flashcard must contain exactly two fields: "front" (a short question or prompt, at most about 20 words) and "back" (the answer, 1 to 3 sentences).`;

function buildFlashcardsPrompt(
  step: RoadmapStep & { readingPath: ReadingPath },
  existingCards: { front: string }[],
) {
  const alreadyCovered =
    existingCards.length > 0
      ? `\n\nThe learner already has flashcards testing these prompts — write NEW cards that test different facts, definitions, or distinctions, not close paraphrases of these:\n${existingCards.map((card) => `- ${card.front}`).join("\n")}\n`
      : "";
  return `Write flashcards for lesson ${step.orderIndex + 1}, "${step.title}", from a reading path about "${step.readingPath.topic}" for a ${LEVEL_COPY[step.readingPath.level]}. Learning outcome: ${step.description}.

Lesson content:
"""
${step.content}
"""
${alreadyCovered}
Return a JSON array of 5 to 8 flashcards drawn only from the lesson content above, each of the form {"front": "...", "back": "..."}. Prefer testing distinct facts, definitions, or distinctions over paraphrasing the same idea twice. Respond with ONLY the JSON array — no markdown fences, no surrounding text.`;
}

// Fixed-interval spaced repetition (not full SM-2) — no cross-session
// ease-factor tuning value at 5-8 cards/lesson volume. Computed from *now*
// on every review, never compounded from the card's previous schedule.
const RATING_INTERVAL_DAYS: Record<FlashcardRating, number> = {
  again: 1,
  good: 4,
  easy: 10,
};

export async function generateStepFlashcards({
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
  if (!step.readingPath.wantFlashcards)
    throw new Error("Flashcards are not enabled for this reading path");
  if (!step.content.trim())
    throw new Error("Lesson content isn't ready yet");

  // Every call generates and appends a fresh batch — this is the "generate
  // more flashcards" entry point, not a one-shot. Existing cards are fed
  // into the prompt so the new batch doesn't just re-test the same facts.
  const existing = await prisma.flashcard.findMany({
    where: { roadmapStepId: stepId },
    orderBy: { createdAt: "asc" },
  });

  const client = await getActiveAiClient();
  const cards = await client.generateStructured({
    system: FLASHCARDS_SYSTEM_PROMPT,
    prompt: buildFlashcardsPrompt(step, existing),
    schema: validateFlashcards,
    maxOutputTokens: 2200,
  });

  await prisma.flashcard.createMany({
    data: cards.map((card) => ({
      roadmapStepId: stepId,
      front: card.front,
      back: card.back,
    })),
  });

  return prisma.flashcard.findMany({
    where: { roadmapStepId: stepId },
    orderBy: { createdAt: "asc" },
  });
}

export async function reviewFlashcard({
  userId,
  pathId,
  cardId,
  rating,
}: {
  userId: string;
  pathId: string;
  cardId: string;
  rating: FlashcardRating;
}) {
  const card = await prisma.flashcard.findFirst({
    where: { id: cardId, roadmapStep: { readingPathId: pathId, readingPath: { userId } } },
  });
  if (!card) return null;

  const nextReviewAt = new Date();
  nextReviewAt.setUTCDate(nextReviewAt.getUTCDate() + RATING_INTERVAL_DAYS[rating]);

  return prisma.flashcard.update({
    where: { id: cardId },
    data: { nextReviewAt, lastRating: rating, reviewCount: { increment: 1 } },
  });
}
