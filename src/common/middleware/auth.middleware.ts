import type { Request, Response, NextFunction } from "express";
import { verifyAccessToken } from "../jwt.ts";
import { prisma } from "../prisma.ts";
import { ApiResponse } from "../ApiResponse.ts";

export async function jwtRequired(req: Request, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    return ApiResponse.unauthorized(res, "Bearer token required");
  }

  let payload;
  try {
    payload = verifyAccessToken(header.slice(7));
  } catch {
    return ApiResponse.unauthorized(res, "Invalid or expired token");
  }

  const user = await prisma.user.findUnique({
    where: { id: payload.sub },
    select: { id: true, tokenVersion: true, isStaff: true, isAdmin: true, isGuest: true },
  });

  // tokenVersion mismatch means the user logged out (or refreshed) since this
  // access token was issued — see User.tokenVersion in schema.prisma.
  if (!user || user.tokenVersion !== payload.tokenVersion) {
    return ApiResponse.unauthorized(res, "Token has been revoked");
  }

  req.user = { id: user.id, isStaff: user.isStaff, isAdmin: user.isAdmin, isGuest: user.isGuest };
  next();
}

export function staffRequired(req: Request, res: Response, next: NextFunction) {
  if (!req.user?.isStaff) {
    return ApiResponse.forbidden(res, "Staff access required");
  }
  next();
}

export function systemAdminRequired(req: Request, res: Response, next: NextFunction) {
  if (!req.user?.isAdmin) {
    return ApiResponse.forbidden(res, "System admin access required");
  }
  next();
}

export function registeredUserRequired(req: Request, res: Response, next: NextFunction) {
  if (!req.user || req.user.isGuest) {
    return ApiResponse.unauthorized(res, "Sign in to access this feature");
  }
  next();
}
