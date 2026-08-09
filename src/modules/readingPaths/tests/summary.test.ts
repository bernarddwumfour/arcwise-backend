import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import { resetDb, createTestUser, issueTestAccessToken, createTestReadingPath } from "./factories.ts";

const { mockGenerateStructured } = vi.hoisted(() => ({ mockGenerateStructured: vi.fn() }));

vi.mock("../../../common/integrations/ai/registry.ts", () => ({
  getActiveAiClient: vi.fn().mockResolvedValue({ generateStructured: mockGenerateStructured }),
}));

beforeEach(() => {
  mockGenerateStructured.mockReset().mockResolvedValue({
    summary: "This lesson covered the core ideas in plain prose, recapping the key facts a learner should remember after finishing.",
  });
});
beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

describe("POST /api/reading-paths/:id/steps/:stepId/summary", () => {
  it("generates and persists a summary for a lesson with content", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantSummaries: true, content: "Full lesson content goes here." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/summary`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.summary.length).toBeGreaterThan(0);
    expect(mockGenerateStructured).toHaveBeenCalledTimes(1);

    const stored = await prisma.roadmapStep.findUniqueOrThrow({ where: { id: step.id } });
    expect(stored.summary.length).toBeGreaterThan(0);
  });

  it("400s when summaries are not enabled for the path", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantSummaries: false, content: "Full lesson content goes here." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/summary`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(mockGenerateStructured).not.toHaveBeenCalled();
  });

  it("400s when the lesson has no content yet", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantSummaries: true, content: "" });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/summary`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(mockGenerateStructured).not.toHaveBeenCalled();
  });

  it("is idempotent — a second call reuses the stored summary without re-calling the AI", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantSummaries: true, content: "Full lesson content goes here." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const first = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/summary`)
      .set("Authorization", `Bearer ${token}`);
    const second = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/summary`)
      .set("Authorization", `Bearer ${token}`);

    expect(second.status).toBe(200);
    expect(second.body.data.summary).toBe(first.body.data.summary);
    expect(mockGenerateStructured).toHaveBeenCalledTimes(1);
  });

  it("404s for another user's lesson", async () => {
    const user = await createTestUser();
    const other = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(other.id, { wantSummaries: true, content: "Full lesson content goes here." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/summary`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
  });

  it("returns a provider error and writes nothing if AI generation fails", async () => {
    mockGenerateStructured.mockRejectedValueOnce(new Error("boom"));
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantSummaries: true, content: "Full lesson content goes here." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/summary`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(500);
    const stored = await prisma.roadmapStep.findUniqueOrThrow({ where: { id: step.id } });
    expect(stored.summary).toBe("");
  });

  it("requires authentication", async () => {
    const user = await createTestUser();
    const path = await createTestReadingPath(user.id, { wantSummaries: true, content: "x" });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app).post(`/api/reading-paths/${path.id}/steps/${step.id}/summary`);
    expect(res.status).toBe(401);
  });
});
