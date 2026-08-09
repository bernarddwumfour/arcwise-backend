import type { Request, Response } from "express";
import { ApiResponse } from "../../../common/ApiResponse.ts";
import { logger } from "../../../common/logger.ts";
import { ValidationError, ProviderError } from "../../../common/AppError.ts";
import {
  validateCreateReadingPath,
  serializeReadingPath,
  serializeReadingPathListItem,
  serializeLessonContent,
  validateUpdateReadingSchedule,
} from "../schemas/readingPath.schemas.ts";
import {
  createReadingPath,
  setRoadmapStepCompletion,
  generateRoadmapStepContent,
  prepareRoadmapStepContentStream,
  updateReadingPathSchedule,
} from "../services/readingPath.service.ts";
import {
  listReadingPathsForUser,
  getReadingPathForUser,
} from "../selectors/readingPath.selectors.ts";

function writeSse(res: Response, event: string, data: object) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

export async function createReadingPathController(req: Request, res: Response) {
  try {
    const data = validateCreateReadingPath(req.body);
    const readingPath = await createReadingPath({
      userId: req.user!.id,
      ...data,
    });
    return ApiResponse.created(res, {
      data: serializeReadingPath(readingPath, { isGuest: req.user!.isGuest }),
      message: "Reading path generated",
    });
  } catch (err) {
    if (err instanceof ValidationError)
      return ApiResponse.validationError(res, err.errors);
    if (err instanceof ProviderError)
      return ApiResponse.serverError(res, err.message);
    logger.error({ err }, "Create reading path error");
    return ApiResponse.serverError(res);
  }
}

export async function generateRoadmapStepContentController(
  req: Request,
  res: Response,
) {
  try {
    const step = await generateRoadmapStepContent({
      userId: req.user!.id,
      pathId: String(req.params.id),
      stepId: String(req.params.stepId),
      isGuest: req.user!.isGuest,
    });
    if (!step) return ApiResponse.notFound(res, "Lesson not found");
    return ApiResponse.success(res, {
      data: serializeLessonContent(step),
      message: "Lesson content ready",
    });
  } catch (err) {
    if (err instanceof Error && err.message === "Sign up to unlock this lesson")
      return ApiResponse.badRequest(res, err.message);
    if (err instanceof ProviderError)
      return ApiResponse.serverError(res, err.message);
    logger.error({ err }, "Generate lesson content error");
    return ApiResponse.serverError(res);
  }
}

export async function streamRoadmapStepContentController(
  req: Request,
  res: Response,
) {
  try {
    const prepared = await prepareRoadmapStepContentStream({
      userId: req.user!.id,
      pathId: String(req.params.id),
      stepId: String(req.params.stepId),
      isGuest: req.user!.isGuest,
    });
    if (!prepared) return ApiResponse.notFound(res, "Lesson not found");

    res.status(200);
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.flushHeaders();

    writeSse(res, "start", { stepId: prepared.step.id });
    let content = "";
    for await (const chunk of prepared.chunks) {
      content += chunk;
      writeSse(res, "chunk", { text: chunk });
    }
    const saved = await prepared.persist(content);
    writeSse(res, "done", { lesson: serializeLessonContent(saved) });
    writeSse(res, "complete", { stepId: saved.id });
    return res.end();
  } catch (err) {
    if (!res.headersSent) {
      if (err instanceof Error && err.message === "Sign up to unlock this lesson")
        return ApiResponse.badRequest(res, err.message);
      logger.error({ err }, "Stream lesson content error");
      if (err instanceof ProviderError)
        return ApiResponse.serverError(res, err.message);
      return ApiResponse.serverError(res);
    }
    logger.error({ err }, "Stream lesson content error");
    writeSse(res, "error", {
      message:
        err instanceof ProviderError
          ? err.message
          : "We couldn't generate this lesson",
    });
    return res.end();
  }
}

export async function updateRoadmapStepController(req: Request, res: Response) {
  if (typeof req.body?.completed !== "boolean")
    return ApiResponse.validationError(res, {
      completed: ["Must be a boolean"],
    });
  try {
    const step = await setRoadmapStepCompletion({
      userId: req.user!.id,
      pathId: String(req.params.id),
      stepId: String(req.params.stepId),
      completed: req.body.completed,
      isGuest: req.user!.isGuest,
    });
    if (!step) return ApiResponse.notFound(res, "Lesson not found");
    return ApiResponse.success(res, {
      data: {
        id: step.id,
        completedAt: step.completedAt?.toISOString() ?? null,
      },
      message: req.body.completed ? "Lesson completed" : "Lesson reopened",
    });
  } catch (err) {
    if (err instanceof Error && err.message === "Sign up to unlock this lesson")
      return ApiResponse.badRequest(res, err.message);
    logger.error({ err }, "Update roadmap step error");
    return ApiResponse.serverError(res);
  }
}

export async function updateReadingPathScheduleController(
  req: Request,
  res: Response,
) {
  try {
    const schedule = validateUpdateReadingSchedule(req.body);
    const path = await updateReadingPathSchedule({
      userId: req.user!.id,
      pathId: String(req.params.id),
      ...schedule,
    });
    if (!path) return ApiResponse.notFound(res, "Reading path not found");
    return ApiResponse.success(res, {
      data: serializeReadingPath(path, { isGuest: req.user!.isGuest }),
      message: "Reading schedule updated",
    });
  } catch (err) {
    if (err instanceof ValidationError)
      return ApiResponse.validationError(res, err.errors);
    logger.error({ err }, "Update reading path schedule error");
    return ApiResponse.serverError(res);
  }
}

export async function listReadingPathsController(req: Request, res: Response) {
  try {
    const paths = await listReadingPathsForUser(req.user!.id);
    return ApiResponse.success(res, {
      data: paths.map(serializeReadingPathListItem),
      message: "Reading paths retrieved",
    });
  } catch (err) {
    logger.error({ err }, "List reading paths error");
    return ApiResponse.serverError(res);
  }
}

export async function getReadingPathController(req: Request, res: Response) {
  try {
    const readingPath = await getReadingPathForUser(
      String(req.params.id),
      req.user!.id,
    );
    if (!readingPath)
      return ApiResponse.notFound(res, "Reading path not found");
    return ApiResponse.success(res, {
      data: serializeReadingPath(readingPath, { isGuest: req.user!.isGuest }),
      message: "Reading path retrieved",
    });
  } catch (err) {
    logger.error({ err }, "Get reading path error");
    return ApiResponse.serverError(res);
  }
}
