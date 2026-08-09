import type { Request, Response } from "express";
import { ApiResponse } from "../../../common/ApiResponse.ts";
import { logger } from "../../../common/logger.ts";
import { ProviderError, ValidationError } from "../../../common/AppError.ts";
import {
  serializeFlashcard,
  serializePathFlashcard,
  validateFlashcardReview,
} from "../schemas/flashcard.schemas.ts";
import { generateStepFlashcards, reviewFlashcard } from "../services/flashcard.service.ts";
import { listFlashcardsForPath } from "../selectors/flashcard.selectors.ts";

export async function generateStepFlashcardsController(req: Request, res: Response) {
  try {
    const cards = await generateStepFlashcards({
      userId: req.user!.id,
      pathId: String(req.params.id),
      stepId: String(req.params.stepId),
      isGuest: req.user!.isGuest,
    });
    if (!cards) return ApiResponse.notFound(res, "Lesson not found");
    return ApiResponse.success(res, {
      data: cards.map(serializeFlashcard),
      message: "Flashcards ready",
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === "Flashcards are not enabled for this reading path" ||
        err.message === "Lesson content isn't ready yet" ||
        err.message === "Sign up to unlock this lesson")
    )
      return ApiResponse.badRequest(res, err.message);
    if (err instanceof ProviderError)
      return ApiResponse.serverError(res, err.message);
    logger.error({ err }, "Generate flashcards error");
    return ApiResponse.serverError(res);
  }
}

export async function listPathFlashcardsController(req: Request, res: Response) {
  try {
    const cards = await listFlashcardsForPath(String(req.params.id), req.user!.id);
    return ApiResponse.success(res, {
      data: cards.map(serializePathFlashcard),
      message: "Flashcards retrieved",
    });
  } catch (err) {
    logger.error({ err }, "List flashcards error");
    return ApiResponse.serverError(res);
  }
}

export async function reviewFlashcardController(req: Request, res: Response) {
  try {
    const { rating } = validateFlashcardReview(req.body);
    const card = await reviewFlashcard({
      userId: req.user!.id,
      pathId: String(req.params.id),
      cardId: String(req.params.cardId),
      rating,
    });
    if (!card) return ApiResponse.notFound(res, "Flashcard not found");
    return ApiResponse.success(res, {
      data: serializeFlashcard(card),
      message: "Flashcard reviewed",
    });
  } catch (err) {
    if (err instanceof ValidationError)
      return ApiResponse.validationError(res, err.errors);
    logger.error({ err }, "Review flashcard error");
    return ApiResponse.serverError(res);
  }
}
