import { z } from "zod";
import { ProviderError } from "../../../common/AppError.ts";
import type { QuizQuestion } from "../../../../generated/prisma/client.ts";

// --- Claude response validation ---
const quizQuestionContentSchema = z.object({
  question: z.string().trim().min(10).max(300),
  options: z.array(z.string().trim().min(1).max(150)).length(4),
  correctOptionIndex: z.number().int().min(0).max(3),
  explanation: z.string().trim().min(10).max(500),
});
const quizQuestionsContentSchema = z.array(quizQuestionContentSchema).min(4).max(6);

export function validateQuizQuestions(raw: unknown) {
  const result = quizQuestionsContentSchema.safeParse(raw);
  if (!result.success)
    throw new ProviderError("AI returned an unexpected quiz format");
  return result.data;
}

// --- serialization ---
export function serializeQuizQuestion(question: QuizQuestion) {
  return {
    id: question.id,
    orderIndex: question.orderIndex,
    question: question.question,
    options: question.options,
    correctOptionIndex: question.correctOptionIndex,
    explanation: question.explanation,
  };
}

export function serializePathQuizQuestion(
  question: QuizQuestion & { roadmapStep: { id: string; title: string; orderIndex: number } },
) {
  return {
    ...serializeQuizQuestion(question),
    stepId: question.roadmapStep.id,
    stepTitle: question.roadmapStep.title,
    stepOrderIndex: question.roadmapStep.orderIndex,
  };
}
