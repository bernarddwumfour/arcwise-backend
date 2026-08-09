import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import {
  resetDb,
  createTestUser,
  issueTestAccessToken,
  createTestReadingPath,
  createTestFlashcard,
} from "./factories.ts";

const { mockGenerateStructured } = vi.hoisted(() => ({ mockGenerateStructured: vi.fn() }));

vi.mock("../../../common/integrations/ai/registry.ts", () => ({
  getActiveAiClient: vi.fn().mockResolvedValue({ generateStructured: mockGenerateStructured }),
}));

const FAKE_CARDS = Array.from({ length: 6 }, (_, i) => ({
  front: `Front ${i + 1}`,
  back: `Back ${i + 1}, a full sentence answer.`,
}));

beforeEach(() => {
  mockGenerateStructured.mockReset().mockResolvedValue(FAKE_CARDS);
});
beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

describe("POST /api/reading-paths/:id/steps/:stepId/flashcards", () => {
  it("generates and persists flashcards for a lesson with content", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantFlashcards: true, content: "Full lesson content." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/flashcards`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(6);
    expect(res.body.data[0].isDue).toBe(true);
  });

  it("400s when flashcards are not enabled for the path", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantFlashcards: false, content: "Full lesson content." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/flashcards`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(mockGenerateStructured).not.toHaveBeenCalled();
  });

  it("appends a new batch on each call instead of returning the same rows", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { wantFlashcards: true, content: "Full lesson content." });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const first = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/flashcards`)
      .set("Authorization", `Bearer ${token}`);
    expect(first.body.data).toHaveLength(6);

    mockGenerateStructured.mockResolvedValueOnce(
      Array.from({ length: 6 }, (_, i) => ({
        front: `Second batch front ${i + 1}`,
        back: `Second batch back ${i + 1}, a full sentence answer.`,
      })),
    );
    const second = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/flashcards`)
      .set("Authorization", `Bearer ${token}`);

    expect(second.body.data).toHaveLength(12);
    const firstIds = first.body.data.map((c: { id: string }) => c.id);
    expect(firstIds.every((id: string) => second.body.data.some((c: { id: string }) => c.id === id))).toBe(true);
    expect(mockGenerateStructured).toHaveBeenCalledTimes(2);
    // Second prompt should reference the first batch's fronts so the model
    // avoids re-testing the same facts.
    const secondPrompt = mockGenerateStructured.mock.calls[1][0].prompt as string;
    expect(secondPrompt).toContain("Front 1");
  });
});

describe("GET /api/reading-paths/:id/flashcards", () => {
  it("computes isDue for never-reviewed, past, and future cards", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { stepCount: 1 });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });

    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    const nextWeek = new Date();
    nextWeek.setUTCDate(nextWeek.getUTCDate() + 7);

    const neverReviewed = await createTestFlashcard(step.id, { nextReviewAt: null });
    const overdue = await createTestFlashcard(step.id, { nextReviewAt: yesterday });
    const future = await createTestFlashcard(step.id, { nextReviewAt: nextWeek });

    const res = await request(app).get(`/api/reading-paths/${path.id}/flashcards`).set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    const byId = Object.fromEntries(res.body.data.map((c: { id: string; isDue: boolean }) => [c.id, c.isDue]));
    expect(byId[neverReviewed.id]).toBe(true);
    expect(byId[overdue.id]).toBe(true);
    expect(byId[future.id]).toBe(false);
  });

  it("does not return another user's flashcards", async () => {
    const user = await createTestUser();
    const other = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(other.id, { stepCount: 1 });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });
    await createTestFlashcard(step.id);

    const res = await request(app).get(`/api/reading-paths/${path.id}/flashcards`).set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(0);
  });
});

describe("PATCH /api/reading-paths/:id/flashcards/:cardId/review", () => {
  it.each([
    ["again", 1],
    ["good", 4],
    ["easy", 10],
  ] as const)("moves nextReviewAt by the right interval for rating %s", async (rating, days) => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { stepCount: 1 });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });
    const card = await createTestFlashcard(step.id);

    const before = Date.now();
    const res = await request(app)
      .patch(`/api/reading-paths/${path.id}/flashcards/${card.id}/review`)
      .set("Authorization", `Bearer ${token}`)
      .send({ rating });
    const after = Date.now();

    expect(res.status).toBe(200);
    expect(res.body.data.lastRating).toBe(rating);
    expect(res.body.data.reviewCount).toBe(1);
    const nextReviewAt = new Date(res.body.data.nextReviewAt).getTime();
    const expectedMs = days * 24 * 60 * 60 * 1000;
    expect(nextReviewAt).toBeGreaterThanOrEqual(before + expectedMs - 5000);
    expect(nextReviewAt).toBeLessThanOrEqual(after + expectedMs + 5000);
  });

  it("computes the next interval from now, not the prior schedule", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { stepCount: 1 });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });
    const farFuture = new Date();
    farFuture.setUTCDate(farFuture.getUTCDate() + 30);
    const card = await createTestFlashcard(step.id, { nextReviewAt: farFuture, reviewCount: 2 });

    const res = await request(app)
      .patch(`/api/reading-paths/${path.id}/flashcards/${card.id}/review`)
      .set("Authorization", `Bearer ${token}`)
      .send({ rating: "again" });

    expect(res.status).toBe(200);
    expect(res.body.data.reviewCount).toBe(3);
    const nextReviewAt = new Date(res.body.data.nextReviewAt);
    const oneDayFromNow = new Date();
    oneDayFromNow.setUTCDate(oneDayFromNow.getUTCDate() + 1);
    expect(Math.abs(nextReviewAt.getTime() - oneDayFromNow.getTime())).toBeLessThan(10_000);
  });

  it("422s for an invalid rating", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { stepCount: 1 });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });
    const card = await createTestFlashcard(step.id);

    const res = await request(app)
      .patch(`/api/reading-paths/${path.id}/flashcards/${card.id}/review`)
      .set("Authorization", `Bearer ${token}`)
      .send({ rating: "meh" });

    expect(res.status).toBe(422);
  });

  it("404s for another user's flashcard", async () => {
    const user = await createTestUser();
    const other = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(other.id, { stepCount: 1 });
    const step = await prisma.roadmapStep.findFirstOrThrow({ where: { readingPathId: path.id } });
    const card = await createTestFlashcard(step.id);

    const res = await request(app)
      .patch(`/api/reading-paths/${path.id}/flashcards/${card.id}/review`)
      .set("Authorization", `Bearer ${token}`)
      .send({ rating: "good" });

    expect(res.status).toBe(404);
  });
});
