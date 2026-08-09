import type { Request, Response } from "express";
import { ApiResponse } from "../../../common/ApiResponse.ts";
import { logger } from "../../../common/logger.ts";
import { ProviderError } from "../../../common/AppError.ts";
import { serializeLessonSummary } from "../schemas/readingPath.schemas.ts";
import { generateStepSummary } from "../services/summary.service.ts";

export async function generateStepSummaryController(req: Request, res: Response) {
  try {
    const step = await generateStepSummary({
      userId: req.user!.id,
      pathId: String(req.params.id),
      stepId: String(req.params.stepId),
      isGuest: req.user!.isGuest,
    });
    if (!step) return ApiResponse.notFound(res, "Lesson not found");
    return ApiResponse.success(res, {
      data: serializeLessonSummary(step),
      message: "Summary ready",
    });
  } catch (err) {
    if (
      err instanceof Error &&
      (err.message === "Summaries are not enabled for this reading path" ||
        err.message === "Lesson content isn't ready yet" ||
        err.message === "Sign up to unlock this lesson")
    )
      return ApiResponse.badRequest(res, err.message);
    if (err instanceof ProviderError)
      return ApiResponse.serverError(res, err.message);
    logger.error({ err }, "Generate lesson summary error");
    return ApiResponse.serverError(res);
  }
}
