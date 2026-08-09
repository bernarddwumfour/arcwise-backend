import type { Request, Response } from "express";
import { ApiResponse } from "../../common/ApiResponse.ts";
import { logger } from "../../common/logger.ts";
import {
  getAdminOverview,
  listAdminReadingPaths,
  listAdminUsers,
  setStaffStatus,
  getAdminAnalytics,
  listAdminContent,
  getAdminReadingPath,
  listSystemLogs,
  getSystemLog,
  getSystemLogStats,
} from "./admin.service.ts";
import { validateLogin } from "../users/schemas/auth.schemas.ts";
import { authenticateUser } from "../users/services/auth.service.ts";
import { buildLoginResponseData } from "../users/controllers/auth.controller.ts";
import { ValidationError } from "../../common/AppError.ts";

const pageFrom = (value: unknown) =>
  Math.max(1, Number.parseInt(String(value ?? "1"), 10) || 1);
const booleanFrom = (value: unknown) =>
  value === "true" ? true : value === "false" ? false : undefined;
const orderFrom = (value: unknown) =>
  value === "asc" ? ("asc" as const) : ("desc" as const);

export async function adminLoginController(req: Request, res: Response) {
  try {
    const credentials = validateLogin(req.body);
    const user = await authenticateUser(credentials);
    if (!user.isStaff)
      return ApiResponse.forbidden(
        res,
        "This account does not have administrator access",
      );
    return ApiResponse.success(res, {
      data: buildLoginResponseData(user),
      message: user.mfaEnabled
        ? "MFA verification required"
        : "Administrator login successful",
    });
  } catch (error) {
    if (error instanceof ValidationError)
      return ApiResponse.validationError(res, error.errors);
    if (
      error instanceof Error &&
      (error.message === "Invalid email or password" ||
        error.message === "Too many failed attempts. Try again later.")
    )
      return ApiResponse.unauthorized(res, error.message);
    throw error;
  }
}

export async function overviewController(_req: Request, res: Response) {
  try {
    return ApiResponse.success(res, { data: await getAdminOverview() });
  } catch (err) {
    logger.error({ err }, "Admin overview error");
    return ApiResponse.serverError(res);
  }
}
export async function analyticsController(_req: Request, res: Response) {
  try {
    return ApiResponse.success(res, { data: await getAdminAnalytics() });
  } catch (err) {
    logger.error({ err }, "Admin analytics error");
    return ApiResponse.serverError(res);
  }
}
export async function contentController(req: Request, res: Response) {
  try {
    return ApiResponse.success(res, {
      data: await listAdminContent({
        page: pageFrom(req.query.page),
        search: String(req.query.search ?? "").trim() || undefined,
      }),
    });
  } catch (err) {
    logger.error({ err }, "Admin content list error");
    return ApiResponse.serverError(res);
  }
}
export async function usersController(req: Request, res: Response) {
  try {
    const allowedSort = ["createdAt", "email", "displayName"] as const;
    const requestedSort = String(req.query.sort_by ?? "createdAt");
    const sortBy =
      allowedSort.find((value) => value === requestedSort) ?? "createdAt";
    return ApiResponse.success(res, {
      data: await listAdminUsers({
        page: pageFrom(req.query.page),
        search: String(req.query.search ?? "").trim() || undefined,
        isStaff: booleanFrom(req.query.isStaff),
        emailVerified: booleanFrom(req.query.emailVerified),
        sortBy,
        sortOrder: orderFrom(req.query.sort_order),
      }),
    });
  } catch (err) {
    logger.error({ err }, "Admin users list error");
    return ApiResponse.serverError(res);
  }
}
export async function staffStatusController(req: Request, res: Response) {
  try {
    if (typeof req.body?.isStaff !== "boolean")
      return ApiResponse.validationError(res, { isStaff: ["Must be a boolean"] });
    const user = await setStaffStatus(
      req.user!.id,
      req.params.id as string,
      req.body.isStaff,
    );
    return ApiResponse.success(res, {
      data: user,
      message: user.isStaff ? "Staff access granted" : "Staff access removed",
    });
  } catch (err) {
    if (err instanceof ValidationError) return ApiResponse.validationError(res, err.errors);
    logger.error({ err }, "Set staff status error");
    return ApiResponse.serverError(res);
  }
}
export async function readingPathsController(req: Request, res: Response) {
  try {
    const allowedSort = ["createdAt", "topic", "level"] as const;
    const requestedSort = String(req.query.sort_by ?? "createdAt");
    const sortBy =
      allowedSort.find((value) => value === requestedSort) ?? "createdAt";
    const status =
      req.query.status === "active" || req.query.status === "archived"
        ? req.query.status
        : undefined;
    const level =
      req.query.level === "beginner" ||
      req.query.level === "intermediate" ||
      req.query.level === "advanced"
        ? req.query.level
        : undefined;
    return ApiResponse.success(res, {
      data: await listAdminReadingPaths({
        page: pageFrom(req.query.page),
        search: String(req.query.search ?? "").trim() || undefined,
        status,
        level,
        sortBy,
        sortOrder: orderFrom(req.query.sort_order),
      }),
    });
  } catch (err) {
    logger.error({ err }, "Admin reading paths list error");
    return ApiResponse.serverError(res);
  }
}
export async function readingPathDetailController(req: Request, res: Response) {
  try {
    const path = await getAdminReadingPath(String(req.params.id));
    if (!path) return ApiResponse.notFound(res, "Reading path not found");
    return ApiResponse.success(res, { data: path });
  } catch (err) {
    logger.error({ err }, "Admin reading path detail error");
    return ApiResponse.serverError(res);
  }
}

const LOG_SEVERITIES = ["debug", "info", "warning", "error", "critical"] as const;

export async function logsController(req: Request, res: Response) {
  try {
    const requestedSeverity = String(req.query.severity ?? "");
    const severity = LOG_SEVERITIES.find((value) => value === requestedSeverity);
    const statusCode = req.query.statusCode
      ? Number.parseInt(String(req.query.statusCode), 10)
      : undefined;
    const startDate = req.query.startDate ? new Date(String(req.query.startDate)) : undefined;
    const endDate = req.query.endDate ? new Date(String(req.query.endDate)) : undefined;
    const allowedSort = ["createdAt", "severity", "statusCode", "appName"] as const;
    const requestedSort = String(req.query.sort_by ?? "createdAt");
    const sortBy = allowedSort.find((value) => value === requestedSort) ?? "createdAt";
    return ApiResponse.success(res, {
      data: await listSystemLogs({
        page: pageFrom(req.query.page),
        appName: String(req.query.appName ?? "").trim() || undefined,
        severity,
        statusCode: Number.isNaN(statusCode) ? undefined : statusCode,
        userEmail: String(req.query.userEmail ?? "").trim() || undefined,
        search: String(req.query.search ?? "").trim() || undefined,
        startDate: startDate && !Number.isNaN(startDate.getTime()) ? startDate : undefined,
        endDate: endDate && !Number.isNaN(endDate.getTime()) ? endDate : undefined,
        sortBy,
        sortOrder: orderFrom(req.query.sort_order),
      }),
    });
  } catch (err) {
    logger.error({ err }, "Admin logs list error");
    return ApiResponse.serverError(res);
  }
}

export async function logDetailController(req: Request, res: Response) {
  try {
    const log = await getSystemLog(String(req.params.id));
    if (!log) return ApiResponse.notFound(res, "Log not found");
    return ApiResponse.success(res, { data: log });
  } catch (err) {
    logger.error({ err }, "Admin log detail error");
    return ApiResponse.serverError(res);
  }
}

export async function logStatsController(req: Request, res: Response) {
  try {
    const days = Number.parseInt(String(req.query.days ?? "7"), 10) || 7;
    return ApiResponse.success(res, {
      data: await getSystemLogStats({
        days,
        appName: String(req.query.appName ?? "").trim() || undefined,
      }),
    });
  } catch (err) {
    logger.error({ err }, "Admin log stats error");
    return ApiResponse.serverError(res);
  }
}
