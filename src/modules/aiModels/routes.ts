import { Router } from "express";
import { jwtRequired, staffRequired } from "../../common/middleware/auth.middleware.ts";
import { listAiModelsController, activateAiModelController } from "./controllers/aiModel.controller.ts";

export const aiModelsRouter = Router();

aiModelsRouter.get("/", jwtRequired, staffRequired, listAiModelsController);
aiModelsRouter.post("/:id/activate", jwtRequired, staffRequired, activateAiModelController);
