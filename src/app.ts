import express from "express";
import cors from "cors";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { env } from "./config/env.ts";
import { logger } from "./common/logger.ts";
import { apiRouter } from "./routes/index.ts";
import { errorHandlerMiddleware } from "./common/middleware/errorHandler.middleware.ts";
import { systemLogMiddleware } from "./common/middleware/systemLog.middleware.ts";

export const app = express();

if (env.NODE_ENV === "production") {
  app.set("trust proxy", 1);
}

app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGIN, credentials: true }));
app.use(express.json());
app.use(pinoHttp({ logger }));
app.use(systemLogMiddleware);

app.use("/api", apiRouter);

app.use(errorHandlerMiddleware);
