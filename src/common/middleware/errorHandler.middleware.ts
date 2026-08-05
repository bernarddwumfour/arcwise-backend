import type { Request, Response, NextFunction } from "express";
import { logger } from "../logger.ts";
import { ApiResponse } from "../ApiResponse.ts";

// Last-resort safety net for anything that throws outside a controller's own
// try/catch (e.g. a middleware itself). Controllers are still expected to
// handle their own expected exceptions — see BACKEND-RULES.md §11.
export function errorHandlerMiddleware(err: unknown, req: Request, res: Response, _next: NextFunction) {
  logger.error({ err, path: req.path, method: req.method }, "Unhandled error");
  return ApiResponse.serverError(res);
}
