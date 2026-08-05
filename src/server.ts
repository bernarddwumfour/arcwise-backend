import { app } from "./app.ts";
import { env } from "./config/env.ts";
import { logger } from "./common/logger.ts";

app.listen(env.PORT, () => {
  logger.info(`myUpskill backend listening on port ${env.PORT}`);
});
