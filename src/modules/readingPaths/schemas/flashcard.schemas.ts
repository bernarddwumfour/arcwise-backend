import { z } from "zod";
import { ValidationError, ProviderError } from "../../../common/AppError.ts";
import type { Flashcard } from "../../../../generated/prisma/client.ts";

// --- Claude response validation ---
const flashcardContentSchema = z.object({
  front: z.string().trim().min(3).max(200),
  back: z.string().trim().min(3).max(600),
});
const flashcardsContentSchema = z.array(flashcardContentSchema).min(5).max(8);

export function validateFlashcards(
  raw: unknown,
): { front: string; back: string }[] {
  const result = flashcardsContentSchema.safeParse(raw);
  if (!result.success)
    throw new ProviderError("AI returned an unexpected flashcards format");
  return result.data;
}

const flashcardReviewSchema = z.object({
  rating: z.enum(["again", "good", "easy"]),
});

export function validateFlashcardReview(data: unknown) {
  const result = flashcardReviewSchema.safeParse(data);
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

// --- serialization ---
export function serializeFlashcard(card: Flashcard) {
  return {
    id: card.id,
    roadmapStepId: card.roadmapStepId,
    front: card.front,
    back: card.back,
    nextReviewAt: card.nextReviewAt?.toISOString() ?? null,
    lastRating: card.lastRating,
    reviewCount: card.reviewCount,
    isDue: card.nextReviewAt === null || card.nextReviewAt.getTime() <= Date.now(),
    createdAt: card.createdAt.toISOString(),
  };
}

export function serializePathFlashcard(
  card: Flashcard & { roadmapStep: { id: string; title: string; orderIndex: number } },
) {
  return {
    ...serializeFlashcard(card),
    stepId: card.roadmapStep.id,
    stepTitle: card.roadmapStep.title,
    stepOrderIndex: card.roadmapStep.orderIndex,
  };
}
