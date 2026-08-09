import { defineConfig } from "vitest/config";
import { config } from "dotenv";

// Load .env.test — points at a separate local Prisma dev Postgres instance
// (see .env.test / BACKEND-RULES.md §14), never the dev database.
const testEnv = config({ path: ".env.test" }).parsed ?? {};

export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["src/**/*.{test,spec}.ts", "src/modules/**/tests/*.test.ts"],
    env: testEnv,
    fileParallelism: false,
    // Default 5000ms occasionally trips on real Prisma round-trips once the
    // suite runs many DB-backed tests back-to-back in one long serial chain
    // against the local dev Postgres — not a slow-query bug, just headroom.
    testTimeout: 15000,
  },
});
