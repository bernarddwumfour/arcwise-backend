import type { Request, Response } from "express";
import { ApiResponse } from "../../../common/ApiResponse.ts";
import { logger } from "../../../common/logger.ts";
import { serializeAiModel } from "../schemas/aiModel.schemas.ts";
import { listAiModels } from "../selectors/aiModel.selectors.ts";
import { activateAiModel } from "../services/aiModel.service.ts";

export async function listAiModelsController(_req: Request, res: Response) {
  try {
    const models = await listAiModels();
    return ApiResponse.success(res, { data: models.map(serializeAiModel), message: "AI models retrieved" });
  } catch (err) {
    logger.error({ err }, "List AI models error");
    return ApiResponse.serverError(res);
  }
}

export async function activateAiModelController(req: Request, res: Response) {
  try {
    const updated = await activateAiModel(String(req.params.id));
    return ApiResponse.success(res, { data: serializeAiModel(updated), message: "AI model activated" });
  } catch (err) {
    if (err instanceof Error && err.message === "AI model not found") {
      return ApiResponse.notFound(res, err.message);
    }
    if (err instanceof Error && err.message.startsWith("No API key configured")) {
      return ApiResponse.badRequest(res, err.message);
    }
    logger.error({ err }, "Activate AI model error");
    return ApiResponse.serverError(res);
  }
}
