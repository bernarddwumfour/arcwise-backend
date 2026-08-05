import pino from "pino";
import { env } from "../config/env.ts";

export const logger = pino({
  level: env.NODE_ENV === "test" ? "silent" : env.NODE_ENV === "production" ? "info" : "debug",
  redact: ["req.headers.authorization", "*.password", "*.passwordHash"],
  transport: env.NODE_ENV === "development" ? { target: "pino-pretty" } : undefined,
});
