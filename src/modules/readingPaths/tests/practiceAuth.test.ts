import { afterAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import {
  createTestGuestUser,
  createTestReadingPath,
  issueTestAccessToken,
  resetDb,
} from "./factories.ts";

beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

describe("quiz and flashcard authentication", () => {
  it("rejects a guest JWT from every quiz and flashcard endpoint", async () => {
    const guest = await createTestGuestUser();
    const token = await issueTestAccessToken(guest.id);
    const path = await createTestReadingPath(guest.id, {
      content: "Full lesson content.",
      wantFlashcards: true,
      wantQuizzes: true,
    });
    const step = await prisma.roadmapStep.findFirstOrThrow({
      where: { readingPathId: path.id },
    });

    const responses = await Promise.all([
      request(app)
        .post(`/api/reading-paths/${path.id}/steps/${step.id}/quiz`)
        .set("Authorization", `Bearer ${token}`),
      request(app)
        .get(`/api/reading-paths/${path.id}/quiz`)
        .set("Authorization", `Bearer ${token}`),
      request(app)
        .post(`/api/reading-paths/${path.id}/steps/${step.id}/flashcards`)
        .set("Authorization", `Bearer ${token}`),
      request(app)
        .get(`/api/reading-paths/${path.id}/flashcards`)
        .set("Authorization", `Bearer ${token}`),
      request(app)
        .patch(`/api/reading-paths/${path.id}/flashcards/card-id/review`)
        .set("Authorization", `Bearer ${token}`)
        .send({ rating: "good" }),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(response.body.message).toBe("Sign in to access this feature");
    }
  });
});
