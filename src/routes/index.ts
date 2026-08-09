import { Router } from "express";
import { usersRouter } from "../modules/users/routes.ts";
import { readingPathsRouter } from "../modules/readingPaths/routes.ts";
import { aiModelsRouter } from "../modules/aiModels/routes.ts";
import { adminRouter } from "../modules/admin/routes.ts";
import { prisma } from "../common/prisma.ts";
import { logger } from "../common/logger.ts";

export const apiRouter = Router();

apiRouter.use("/users", usersRouter);
apiRouter.use("/reading-paths", readingPathsRouter);
apiRouter.use("/ai-models", aiModelsRouter);
apiRouter.use("/admin", adminRouter);

const HEALTH_CHECK_TIMEOUT_MS = 3000;

// Readiness, not just liveness — an unconditional 200 here would keep
// looking healthy through a full DB outage while every real request fails.
apiRouter.get("/health", async (_req, res) => {
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_resolve, reject) =>
        setTimeout(() => reject(new Error("Health check DB query timed out")), HEALTH_CHECK_TIMEOUT_MS),
      ),
    ]);
    return res.status(200).json({ success: true, message: "ok" });
  } catch (err) {
    logger.error({ err }, "Health check failed");
    return res.status(503).json({ success: false, message: "Database unreachable" });
  }
});
