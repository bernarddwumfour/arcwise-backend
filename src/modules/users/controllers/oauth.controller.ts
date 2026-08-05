import type { Request, Response } from "express";
import { z } from "zod";
import { ApiResponse } from "../../../common/ApiResponse.ts";
import { logger } from "../../../common/logger.ts";
import { ValidationError, ProviderError } from "../../../common/AppError.ts";
import { googleOAuthLogin } from "../services/oauth.service.ts";
import { buildLoginResponseData } from "./auth.controller.ts";

const googleLoginSchema = z.object({ code: z.string().min(1, "code is required") });

export async function googleLoginController(req: Request, res: Response) {
  try {
    const result = googleLoginSchema.safeParse(req.body);
    if (!result.success) {
      throw new ValidationError({ code: ["code is required"] });
    }

    const user = await googleOAuthLogin(result.data.code);
    const responseData = buildLoginResponseData(user);
    return ApiResponse.success(res, {
      data: responseData,
      message: "requiresMfa" in responseData ? "MFA verification required" : "Google login successful",
    });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    if (err instanceof ProviderError) return ApiResponse.badRequest(res, err.message);
    logger.error({ err }, "Google login error");
    return ApiResponse.serverError(res);
  }
}
