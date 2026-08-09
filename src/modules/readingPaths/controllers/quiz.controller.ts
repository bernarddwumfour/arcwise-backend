import type { Request, Response } from "express";
import { ApiResponse } from "../../../common/ApiResponse.ts";
import { logger } from "../../../common/logger.ts";
import { ProviderError } from "../../../common/AppError.ts";
import { serializeQuizQuestion, serializePathQuizQuestion } from "../schemas/quiz.schemas.ts";
import { generateStepQuiz } from "../services/quiz.service.ts";
import { listQuizQuestionsForPath } from "../selectors/quiz.selectors.ts";

export async function generateStepQuizController(req: Request, res: Response) {
  try {
    const questions = await generateStepQuiz({
      userId: req.user!.id,
      pathId: String(req.params.id),
      stepId: String(req.params.stepId),
      isGuest: req.user!.isGuest,
    });
    if (!questions) return ApiResponse.notFound(res, "Lesson not found");
    return ApiResponse.success(res, {
      data: questions.map(serializeQuizQuestion),
      message: "Quiz ready",
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === "Quizzes are not enabled for this reading path" ||
        err.message === "Lesson content isn't ready yet" ||
        err.message === "Sign up to unlock this lesson")
    )
      return ApiResponse.badRequest(res, err.message);
    if (err instanceof ProviderError)
      return ApiResponse.serverError(res, err.message);
    logger.error({ err }, "Generate quiz error");
    return ApiResponse.serverError(res);
  }
}

export async function listPathQuizQuestionsController(req: Request, res: Response) {
  try {
    const questions = await listQuizQuestionsForPath(String(req.params.id), req.user!.id);
    return ApiResponse.success(res, {
      data: questions.map(serializePathQuizQuestion),
      message: "Quiz questions retrieved",
    });
  } catch (err) {
    logger.error({ err }, "List quiz questions error");
    return ApiResponse.serverError(res);
  }
}
