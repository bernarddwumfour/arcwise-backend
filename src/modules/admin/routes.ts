import { Router } from "express";
import {
  jwtRequired,
  staffRequired,
} from "../../common/middleware/auth.middleware.ts";
import {
  adminLoginController,
  overviewController,
  readingPathsController,
  staffStatusController,
  usersController,
  analyticsController,
  contentController,
  readingPathDetailController,
} from "./admin.controller.ts";

export const adminRouter = Router();
adminRouter.post("/login", adminLoginController);
adminRouter.use(jwtRequired, staffRequired);
adminRouter.get("/overview", overviewController);
adminRouter.get("/analytics", analyticsController);
adminRouter.get("/content", contentController);
adminRouter.get("/users", usersController);
adminRouter.patch("/users/:id/staff", staffStatusController);
adminRouter.get("/reading-paths", readingPathsController);
adminRouter.get("/reading-paths/:id", readingPathDetailController);
