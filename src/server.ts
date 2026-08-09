import { app } from "./app.ts";
import { env } from "./config/env.ts";
import { logger } from "./common/logger.ts";
import { prisma } from "./common/prisma.ts";
import { seedSystemAdmins } from "./common/adminSeed.ts";

// Non-fatal by design — a DB hiccup during this step shouldn't take the
// whole server down (same philosophy as the fire-and-forget email/log
// writes elsewhere in this app).
await seedSystemAdmins().catch((err) => {
  logger.error({ err }, "System admin seed step failed unexpectedly");
});

const server = app.listen(env.PORT, () => {
  logger.info(`Arcwise backend listening on port ${env.PORT}`);
});

// Without this, a deploy's SIGTERM kills the process immediately — dropping
// any in-flight request, including the AI-generation calls that routinely
// take 30-180s (see AI_CLIENT_TIMEOUT_MS). server.close() stops accepting
// new connections but lets existing ones finish; the hard-exit timer is a
// safety net in case one never does.
const SHUTDOWN_GRACE_PERIOD_MS = 30_000;

function shutdown(signal: string) {
  logger.info(`Received ${signal}, shutting down gracefully`);
  const forceExit = setTimeout(() => {
    logger.error("Graceful shutdown timed out, forcing exit");
    process.exit(1);
  }, SHUTDOWN_GRACE_PERIOD_MS);
  forceExit.unref();

  server.close(async (err) => {
    if (err) logger.error({ err }, "Error while closing server");
    await prisma.$disconnect();
    clearTimeout(forceExit);
    process.exit(err ? 1 : 0);
  });
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
