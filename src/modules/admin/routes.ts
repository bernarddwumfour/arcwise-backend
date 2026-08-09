import { Router } from "express";
import {
  jwtRequired,
  staffRequired,
  systemAdminRequired,
} from "../../common/middleware/auth.middleware.ts";
import { loginLimiter } from "../../common/middleware/rateLimiters.ts";
import {
  adminLoginController,
  overviewController,
  readingPathsController,
  staffStatusController,
  usersController,
  analyticsController,
  contentController,
  readingPathDetailController,
  logsController,
  logStatsController,
  logDetailController,
} from "./admin.controller.ts";

export const adminRouter = Router();
adminRouter.post("/login", loginLimiter, adminLoginController);
adminRouter.use(jwtRequired, staffRequired);
adminRouter.get("/overview", overviewController);
adminRouter.get("/analytics", analyticsController);
adminRouter.get("/content", contentController);
adminRouter.get("/users", usersController);
adminRouter.patch("/users/:id/staff", systemAdminRequired, staffStatusController);
adminRouter.get("/reading-paths", readingPathsController);
adminRouter.get("/reading-paths/:id", readingPathDetailController);
adminRouter.get("/logs", systemAdminRequired, logsController);
// Registered before /logs/:id so "stats" isn't swallowed as an :id param.
adminRouter.get("/logs/stats", systemAdminRequired, logStatsController);
adminRouter.get("/logs/:id", systemAdminRequired, logDetailController);
