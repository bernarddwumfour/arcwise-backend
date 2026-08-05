import { Router } from "express";
import { jwtRequired } from "../../common/middleware/auth.middleware.ts";
import {
  createReadingPathController,
  listReadingPathsController,
  getReadingPathController,
  updateRoadmapStepController,
  generateRoadmapStepContentController,
  streamRoadmapStepContentController,
  updateReadingPathScheduleController,
} from "./controllers/readingPath.controller.ts";

export const readingPathsRouter = Router();

readingPathsRouter.post("/", jwtRequired, createReadingPathController);
readingPathsRouter.get("/", jwtRequired, listReadingPathsController);
readingPathsRouter.get("/:id", jwtRequired, getReadingPathController);
readingPathsRouter.patch(
  "/:id/schedule",
  jwtRequired,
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
  generateRoadmapStepContentController,
);
readingPathsRouter.post(
  "/:id/steps/:stepId/content/stream",
  jwtRequired,
  streamRoadmapStepContentController,
);
