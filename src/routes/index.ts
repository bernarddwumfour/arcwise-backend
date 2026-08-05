import { Router } from "express";
import { usersRouter } from "../modules/users/routes.ts";
import { readingPathsRouter } from "../modules/readingPaths/routes.ts";
import { aiModelsRouter } from "../modules/aiModels/routes.ts";
import { adminRouter } from "../modules/admin/routes.ts";

export const apiRouter = Router();

apiRouter.use("/users", usersRouter);
apiRouter.use("/reading-paths", readingPathsRouter);
apiRouter.use("/ai-models", aiModelsRouter);
apiRouter.use("/admin", adminRouter);

apiRouter.get("/health", (_req, res) =>
  res.status(200).json({ success: true, message: "ok" }),
);
