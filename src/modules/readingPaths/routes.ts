import { Router } from "express";
import {
  jwtRequired,
  registeredUserRequired,
} from "../../common/middleware/auth.middleware.ts";
import { guestReadingPathLimiter, aiGenerationLimiter } from "../../common/middleware/rateLimiters.ts";
import {
  createReadingPathController,
  listReadingPathsController,
  getReadingPathController,
  updateRoadmapStepController,
  generateRoadmapStepContentController,
  streamRoadmapStepContentController,
  updateReadingPathScheduleController,
} from "./controllers/readingPath.controller.ts";
import { createGuestReadingPathController } from "./controllers/guest.controller.ts";
import { generateStepSummaryController } from "./controllers/summary.controller.ts";
import {
  generateStepFlashcardsController,
  listPathFlashcardsController,
  reviewFlashcardController,
} from "./controllers/flashcard.controller.ts";
import {
  generateStepQuizController,
  listPathQuizQuestionsController,
} from "./controllers/quiz.controller.ts";

export const readingPathsRouter = Router();

readingPathsRouter.post(
  "/guest",
  guestReadingPathLimiter,
  createGuestReadingPathController,
);
readingPathsRouter.post("/", jwtRequired, aiGenerationLimiter, createReadingPathController);
readingPathsRouter.get("/", jwtRequired, listReadingPathsController);
readingPathsRouter.get("/:id", jwtRequired, getReadingPathController);
readingPathsRouter.patch(
  "/:id/schedule",
  jwtRequired,
  registeredUserRequired,
  updateReadingPathScheduleController,
);
readingPathsRouter.patch(
  "/:id/steps/:stepId",
  jwtRequired,
  updateRoadmapStepController,
);
readingPathsRouter.post(
  "/:id/steps/:stepId/content",
  jwtRequired,
  aiGenerationLimiter,
  generateRoadmapStepContentController,
);
readingPathsRouter.post(
  "/:id/steps/:stepId/content/stream",
  jwtRequired,
  aiGenerationLimiter,
  streamRoadmapStepContentController,
);
readingPathsRouter.post(
  "/:id/steps/:stepId/summary",
  jwtRequired,
  aiGenerationLimiter,
  generateStepSummaryController,
);
readingPathsRouter.post(
  "/:id/steps/:stepId/flashcards",
  jwtRequired,
  registeredUserRequired,
  aiGenerationLimiter,
  generateStepFlashcardsController,
);
readingPathsRouter.get(
  "/:id/flashcards",
  jwtRequired,
  registeredUserRequired,
  listPathFlashcardsController,
);
readingPathsRouter.patch(
  "/:id/flashcards/:cardId/review",
  jwtRequired,
  registeredUserRequired,
  reviewFlashcardController,
);
readingPathsRouter.post(
  "/:id/steps/:stepId/quiz",
  jwtRequired,
  registeredUserRequired,
  aiGenerationLimiter,
  generateStepQuizController,
);
readingPathsRouter.get(
  "/:id/quiz",
  jwtRequired,
  registeredUserRequired,
  listPathQuizQuestionsController,
);
