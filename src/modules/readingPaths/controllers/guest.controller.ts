import type { Request, Response } from "express";
import { ApiResponse } from "../../../common/ApiResponse.ts";
import { logger } from "../../../common/logger.ts";
import { ValidationError, ProviderError } from "../../../common/AppError.ts";
import {
  validateCreateReadingPath,
  serializeReadingPath,
} from "../schemas/readingPath.schemas.ts";
import { serializeUser } from "../../users/schemas/auth.schemas.ts";
import { createGuestReadingPath } from "../services/guest.service.ts";

export async function createGuestReadingPathController(req: Request, res: Response) {
  try {
    const data = validateCreateReadingPath(req.body);
    const { user, tokens, readingPath } = await createGuestReadingPath(data);
    return ApiResponse.created(res, {
      data: {
        user: serializeUser(user),
        tokens,
        readingPath: serializeReadingPath(readingPath, { isGuest: true }),
      },
      message: "Reading path generated",
    });
  } catch (err) {
    if (err instanceof ValidationError)
      return ApiResponse.validationError(res, err.errors);
    if (err instanceof ProviderError)
      return ApiResponse.serverError(res, err.message);
    logger.error({ err }, "Create guest reading path error");
    return ApiResponse.serverError(res);
  }
}
