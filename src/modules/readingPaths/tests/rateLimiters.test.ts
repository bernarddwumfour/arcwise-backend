import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import { resetDb, createTestUser, issueTestAccessToken } from "./factories.ts";

const { mockGenerateStructured } = vi.hoisted(() => ({
  mockGenerateStructured: vi.fn(),
}));

vi.mock("../../../common/integrations/ai/registry.ts", () => ({
  getActiveAiClient: vi.fn().mockResolvedValue({ generateStructured: mockGenerateStructured }),
}));

beforeEach(() => {
  mockGenerateStructured.mockReset().mockResolvedValue(
    Array.from({ length: 5 }, (_, i) => ({ title: `Step ${i + 1}`, description: "Do the thing." })),
  );
});
beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

// Isolated from the other reading-path test files on purpose — this file
// exists purely to prove the per-user AI-generation limiter trips, without
// sharing its request budget with unrelated correctness assertions.
describe("AI-generation rate limiting", () => {
  it("blocks further generation calls from the same account once tripped", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);

    let limited: { status: number; body: { message: string } } | undefined;
    for (let i = 0; i < 45 && !limited; i++) {
      const res = await request(app)
        .post("/api/reading-paths")
        .set("Authorization", `Bearer ${token}`)
        .send({ topic: `Topic ${i}`, purpose: "personal", level: "beginner" });
      if (res.status === 400 && res.body.message?.includes("hourly limit")) {
        limited = res;
      }
    }
    expect(limited).toBeDefined();
  });

  it("keys the limit per account, not per IP — a different user is unaffected", async () => {
    const heavyUser = await createTestUser();
    const heavyToken = await issueTestAccessToken(heavyUser.id);
    for (let i = 0; i < 40; i++) {
      await request(app)
        .post("/api/reading-paths")
        .set("Authorization", `Bearer ${heavyToken}`)
        .send({ topic: `Topic ${i}`, purpose: "personal", level: "beginner" });
    }

    const otherUser = await createTestUser();
    const otherToken = await issueTestAccessToken(otherUser.id);
    const res = await request(app)
      .post("/api/reading-paths")
      .set("Authorization", `Bearer ${otherToken}`)
      .send({ topic: "Fresh topic", purpose: "personal", level: "beginner" });

    expect(res.status).toBe(201);
  });
});
