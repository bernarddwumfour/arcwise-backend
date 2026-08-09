import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import { resetDb, createTestUser, issueTestAccessToken, createTestReadingPath } from "./factories.ts";

const { mockGenerateStructured } = vi.hoisted(() => ({ mockGenerateStructured: vi.fn() }));

vi.mock("../../../common/integrations/ai/registry.ts", () => ({
  getActiveAiClient: vi.fn().mockResolvedValue({ generateStructured: mockGenerateStructured }),
}));

const FAKE_QUESTIONS = Array.from({ length: 5 }, (_, i) => ({
  question: `Question ${i + 1}?`,
  options: ["A", "B", "C", "D"],
  correctOptionIndex: i % 4,
  explanation: `Explanation for question ${i + 1}.`,
}));

beforeEach(() => {
  mockGenerateStructured.mockReset().mockResolvedValue(FAKE_QUESTIONS);
});
beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

describe("POST /api/reading-paths/:id/steps/:stepId/quiz", () => {
  it("generates and persists a quiz for a lesson with content", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantQuizzes: true, content: "Full lesson content." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/quiz`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(5);
    expect(res.body.data[0].options).toHaveLength(4);
    expect(res.body.data.map((q: { orderIndex: number }) => q.orderIndex)).toEqual([0, 1, 2, 3, 4]);
  });

  it("400s when quizzes are not enabled for the path", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantQuizzes: false, content: "Full lesson content." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/quiz`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(mockGenerateStructured).not.toHaveBeenCalled();
  });

  it("400s when the lesson has no content yet", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantQuizzes: true, content: "" });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/quiz`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(mockGenerateStructured).not.toHaveBeenCalled();
  });

  it("appends a new batch on each call instead of returning the same rows", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantQuizzes: true, content: "Full lesson content." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const first = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/quiz`)
      .set("Authorization", `Bearer ${token}`);
    expect(first.body.data).toHaveLength(5);

    mockGenerateStructured.mockResolvedValueOnce(
      Array.from({ length: 4 }, (_, i) => ({
        question: `Second batch question ${i + 1}?`,
        options: ["A", "B", "C", "D"],
        correctOptionIndex: i % 4,
        explanation: `Second batch explanation ${i + 1}.`,
      })),
    );
    const second = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/quiz`)
      .set("Authorization", `Bearer ${token}`);

    expect(second.body.data).toHaveLength(9);
    expect(second.body.data.map((q: { orderIndex: number }) => q.orderIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    const firstIds = first.body.data.map((q: { id: string }) => q.id);
    expect(firstIds.every((id: string) => second.body.data.some((q: { id: string }) => q.id === id))).toBe(true);
    expect(mockGenerateStructured).toHaveBeenCalledTimes(2);
    const secondPrompt = mockGenerateStructured.mock.calls[1][0].prompt as string;
    expect(secondPrompt).toContain("Question 1?");
  });

  it("404s for another user's lesson", async () => {
    const user = await createTestUser();
    const other = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(other.id, { wantQuizzes: true, content: "Full lesson content." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/quiz`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
  });
});

describe("GET /api/reading-paths/:id/quiz", () => {
  it("lists questions across lessons, ordered by lesson then question order", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, {
      wantQuizzes: true,
      stepCount: 2,
      content: "Full lesson content.",
    });
    const steps = await prisma.roadmapStep.findMany({
      where: { readingPathId: path.id },
      orderBy: { orderIndex: "asc" },
    });

    await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${steps[1].id}/quiz`)
      .set("Authorization", `Bearer ${token}`);
    await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${steps[0].id}/quiz`)
      .set("Authorization", `Bearer ${token}`);

    const res = await request(app)
      .get(`/api/reading-paths/${path.id}/quiz`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(10);
    expect(res.body.data[0].stepId).toBe(steps[0].id);
    expect(res.body.data[0].stepOrderIndex).toBe(0);
    expect(res.body.data[5].stepId).toBe(steps[1].id);
    expect(res.body.data[5].stepOrderIndex).toBe(1);
  });

  it("does not return another user's quiz questions", async () => {
    const user = await createTestUser();
    const other = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(other.id, { wantQuizzes: true, content: "Full lesson content." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });
    await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/quiz`)
      .set("Authorization", `Bearer ${await issueTestAccessToken(other.id)}`);

    const res = await request(app)
      .get(`/api/reading-paths/${path.id}/quiz`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(0);
  });
});
