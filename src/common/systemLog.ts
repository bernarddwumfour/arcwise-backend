import { prisma } from "./prisma.ts";
import { logger } from "./logger.ts";
import type { LogSeverity } from "../../generated/prisma/enums.ts";

// Structured, queryable audit log — mirrors estore's SystemLog pattern
// (estore-backend/apps/common/{models,logging}.py): logs via the existing
// Pino logger (debugging/monitoring) AND best-effort persists to Postgres
// (admin-console filtering/analysis). A persistence failure must never
// break the caller — this is a side channel, not the source of truth for
// whether the underlying action succeeded.
const PINO_METHOD: Record<LogSeverity, "debug" | "info" | "warn" | "error" | "fatal"> = {
  debug: "debug",
  info: "info",
  warning: "warn",
  error: "error",
  critical: "fatal",
};

function safeExtraData(extra: Record<string, unknown> | undefined) {
  if (!extra) return {};
  try {
    return JSON.parse(
      JSON.stringify(extra, (_key, value) => (value instanceof Error ? value.message : value)),
    );
  } catch {
    return { _unserializable: true };
  }
}

export async function logAction({
  severity,
  appName,
  action,
  description,
  statusCode,
  userId,
  userEmail,
  ipAddress,
  path,
  method,
  extra,
}: {
  severity: LogSeverity;
  appName: string;
  action: string;
  description: string;
  statusCode: number;
  userId?: string | null;
  userEmail?: string | null;
  ipAddress?: string | null;
  path?: string | null;
  method?: string | null;
  extra?: Record<string, unknown>;
}) {
  logger[PINO_METHOD[severity]]({ appName, action, statusCode, userId, extra }, description);

  // DEBUG-severity rows aren't persisted — matches estore's noise-reduction
  // rule (start-of-request markers etc. would otherwise dominate the table).
  if (severity === "debug") return;

  try {
    await prisma.systemLog.create({
      data: {
        appName: appName.slice(0, 50),
        action: action.slice(0, 100),
        severity,
        description,
        statusCode,
        userId: userId ?? null,
        userEmail: userEmail ?? null,
        ipAddress: ipAddress ?? null,
        path: path?.slice(0, 500) ?? null,
        method: method?.slice(0, 10) ?? null,
        extraData: safeExtraData(extra),
      },
    });
  } catch (err) {
    logger.error({ err }, "Failed to persist system log");
  }
}
