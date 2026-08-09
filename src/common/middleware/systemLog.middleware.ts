import type { Request, Response, NextFunction } from "express";
import { logAction } from "../systemLog.ts";

const MUTATING_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

function inferAppName(path: string): string {
  return path.split("/").filter(Boolean)[1] ?? "unknown";
}

// One deliberate deviation from estore's per-view manual logging calls: this
// single middleware covers "log every mutating request" for the whole API
// at once, fitting this codebase's thin-controller convention instead of
// duplicating estore's per-view boilerplate across ~25+ endpoints.
// Business-event-specific entries (e.g. "guest path claimed") can still be
// added later at individual call sites via the same logAction() helper.
export function systemLogMiddleware(req: Request, res: Response, next: NextFunction) {
  if (!MUTATING_METHODS.has(req.method)) return next();

  const start = Date.now();
  res.on("finish", () => {
    const path = req.originalUrl.split("?")[0]!;
    const statusCode = res.statusCode;
    const severity = statusCode >= 500 ? "error" : statusCode >= 400 ? "warning" : "info";
    void logAction({
      severity,
      appName: inferAppName(path),
      action: `${req.method} ${path}`,
      description: `${req.method} ${path} → ${statusCode}`,
      statusCode,
      userId: req.user?.id ?? null,
      path,
      method: req.method,
      ipAddress: req.ip ?? null,
      extra: { durationMs: Date.now() - start },
    });
  });

  next();
}
