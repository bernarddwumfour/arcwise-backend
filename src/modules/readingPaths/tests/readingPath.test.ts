import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import {
  resetDb,
  createTestUser,
  issueTestAccessToken,
  createTestReadingPath,
} from "./factories.ts";

const { mockGenerateStructured, mockStreamText } = vi.hoisted(() => ({
  mockGenerateStructured: vi.fn(),
  mockStreamText: vi.fn(),
}));

vi.mock("../../../common/integrations/ai/registry.ts", () => ({
  getActiveAiClient: vi
    .fn()
    .mockResolvedValue({
      generateStructured: mockGenerateStructured,
      streamText: mockStreamText,
    }),
}));

beforeEach(() => {
  mockGenerateStructured.mockReset().mockResolvedValue(
    Array.from({ length: 5 }, (_, i) => ({
      title: `Step ${i + 1}`,
      description: "Do the thing.",
      estimatedMinutes: 20,
    })),
  );
  mockStreamText.mockReset().mockImplementation(async function* () {
    yield "# Lesson\n\n";
    yield "A".repeat(600);
  });
});
beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

describe("POST /api/reading-paths", () => {
  it("creates a reading path with an AI-generated roadmap", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);

    const res = await request(app)
      .post("/api/reading-paths")
      .set("Authorization", `Bearer ${token}`)
      .send({
        topic: "Distributed systems",
        purpose: "career_growth",
        level: "intermediate",
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.topic).toBe("Distributed systems");
    expect(res.body.data.purpose).toBe("career_growth");
    expect(res.body.data.level).toBe("intermediate");
    expect(res.body.data.steps).toHaveLength(5);
    expect(res.body.data.steps[0].orderIndex).toBe(0);
    expect(res.body.data.totalEstimatedMinutes).toBe(300);
    expect(res.body.data.readingDaysPerWeek).toBe(5);
    expect(res.body.data.readingDays).toEqual([
      "monday",
      "tuesday",
      "wednesday",
      "thursday",
      "friday",
    ]);
    expect(res.body.data.steps[0].hasContent).toBe(false);
    expect(res.body.data.steps[0].estimatedMinutes).toBe(60);
    expect(
      res.body.data.steps.map((s: { orderIndex: number }) => s.orderIndex),
    ).toEqual([0, 1, 2, 3, 4]);
  });

  it("rejects a missing topic", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);

    const res = await request(app)
      .post("/api/reading-paths")
      .set("Authorization", `Bearer ${token}`)
      .send({ purpose: "personal", level: "beginner" });

    expect(res.status).toBe(422);
    expect(res.body.errors.topic).toBeDefined();
  });

  it("returns a provider error if AI generation fails", async () => {
    mockGenerateStructured.mockRejectedValueOnce(new Error("boom"));
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);

    const res = await request(app)
      .post("/api/reading-paths")
      .set("Authorization", `Bearer ${token}`)
      .send({
        topic: "Distributed systems",
        purpose: "personal",
        level: "beginner",
      });

    expect(res.status).toBe(500);
    expect(res.body.success).toBe(false);

    const stored = await prisma.readingPath.findMany({
      where: { userId: user.id },
    });
    expect(stored).toHaveLength(0);
  });

  it("requires authentication", async () => {
    const res = await request(app).post("/api/reading-paths").send({
      topic: "Distributed systems",
      purpose: "personal",
      level: "beginner",
    });

    expect(res.status).toBe(401);
  });
});

describe("PATCH /api/reading-paths/:id/schedule", () => {
  it("updates the path schedule and applies its duration to every lesson", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { stepCount: 3 });

    const res = await request(app)
      .patch(`/api/reading-paths/${path.id}/schedule`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        readingDays: ["monday", "wednesday", "friday"],
        minutesPerReadingDay: 45,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.readingDaysPerWeek).toBe(3);
    expect(res.body.data.readingDays).toEqual([
      "monday",
      "wednesday",
      "friday",
    ]);
    expect(res.body.data.minutesPerReadingDay).toBe(45);
    expect(res.body.data.totalEstimatedMinutes).toBe(135);
    expect(
      res.body.data.steps.map((step: { estimatedMinutes: number }) =>
        step.estimatedMinutes,
      ),
    ).toEqual([45, 45, 45]);
  });

  it("does not update another user's reading path", async () => {
    const user = await createTestUser();
    const other = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(other.id);

    const res = await request(app)
      .patch(`/api/reading-paths/${path.id}/schedule`)
      .set("Authorization", `Bearer ${token}`)
      .send({
        readingDays: ["monday", "wednesday", "saturday"],
        minutesPerReadingDay: 45,
      });

    expect(res.status).toBe(404);
  });

  it("rejects allocations that exceed the user's capacity on an overlapping day", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const first = await createTestReadingPath(user.id);
    const second = await createTestReadingPath(user.id);
    await prisma.readingPath.update({
      where: { id: first.id },
      data: { readingDays: ["monday"], minutesPerReadingDay: 90 },
    });

    const res = await request(app)
      .patch(`/api/reading-paths/${second.id}/schedule`)
      .set("Authorization", `Bearer ${token}`)
      .send({ readingDays: ["monday"], minutesPerReadingDay: 45 });

    expect(res.status).toBe(422);
    expect(res.body.errors.readingDays[0]).toContain("30 minutes remaining");
  });

  it("rejects a path day outside the general reading schedule", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id);

    const res = await request(app)
      .patch(`/api/reading-paths/${path.id}/schedule`)
      .set("Authorization", `Bearer ${token}`)
      .send({ readingDays: ["sunday"], minutesPerReadingDay: 30 });

    expect(res.status).toBe(422);
    expect(res.body.errors.readingDays[0]).toContain("not enabled");
  });
});

describe("PATCH /api/reading-paths/:id/steps/:stepId", () => {
  it("marks an owned lesson complete", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { stepCount: 1 });
    const step = await prisma.roadmapStep.findFirstOrThrow({
      where: { readingPathId: path.id },
    });
    const res = await request(app)
      .patch(`/api/reading-paths/${path.id}/steps/${step.id}`)
      .set("Authorization", `Bearer ${token}`)
      .send({ completed: true });
    expect(res.status).toBe(200);
    expect(res.body.data.completedAt).toBeTypeOf("string");
    const updatedUser = await prisma.user.findUniqueOrThrow({
      where: { id: user.id },
    });
    expect(updatedUser.currentStreak).toBe(1);
    expect(updatedUser.longestStreak).toBe(1);
    expect(updatedUser.lastActiveDate).not.toBeNull();
  });
});

describe("POST /api/reading-paths/:id/steps/:stepId/content", () => {
  it("generates and persists content for an owned lesson", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { stepCount: 1 });
    const step = await prisma.roadmapStep.findFirstOrThrow({
      where: { readingPathId: path.id },
    });
    mockGenerateStructured.mockResolvedValueOnce({ content: "A".repeat(600) });
    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/content`)
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.content).toHaveLength(600);
    expect(
      (await prisma.roadmapStep.findUniqueOrThrow({ where: { id: step.id } }))
        .content,
    ).toHaveLength(600);
  });
});

describe("POST /api/reading-paths/:id/steps/:stepId/content/stream", () => {
  it("streams SSE chunks and persists the completed lesson", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const path = await createTestReadingPath(user.id, { stepCount: 1 });
    const step = await prisma.roadmapStep.findFirstOrThrow({
      where: { readingPathId: path.id },
    });

    const res = await request(app)
      .post(`/api/reading-paths/${path.id}/steps/${step.id}/content/stream`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/event-stream");
    expect(res.text).toContain("event: start");
    expect(res.text).toContain("event: chunk");
    expect(res.text).toContain("event: done");
    expect(res.text).toContain("event: complete");
    expect(
      (await prisma.roadmapStep.findUniqueOrThrow({ where: { id: step.id } }))
        .content,
    ).toBe(`# Lesson\n\n${"A".repeat(600)}`);
  });
});

describe("GET /api/reading-paths", () => {
  it("lists the authenticated user's reading paths without full steps", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    await createTestReadingPath(user.id, {
      topic: "Rust ownership",
      stepCount: 7,
    });

    const res = await request(app)
      .get("/api/reading-paths")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].topic).toBe("Rust ownership");
    expect(res.body.data[0].stepCount).toBe(7);
    expect(res.body.data[0].steps).toBeUndefined();
  });

  it("does not return another user's reading paths", async () => {
    const user = await createTestUser();
    const other = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    await createTestReadingPath(other.id);

    const res = await request(app)
      .get("/api/reading-paths")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(0);
  });
});

describe("GET /api/reading-paths/:id", () => {
  it("returns the reading path with ordered steps", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const readingPath = await createTestReadingPath(user.id, { stepCount: 3 });

    const res = await request(app)
      .get(`/api/reading-paths/${readingPath.id}`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(readingPath.id);
    expect(res.body.data.steps).toHaveLength(3);
  });

  it("404s for another user's reading path", async () => {
    const user = await createTestUser();
    const other = await createTestUser();
    const token = await issueTestAccessToken(user.id);
    const readingPath = await createTestReadingPath(other.id);

    const res = await request(app)
      .get(`/api/reading-paths/${readingPath.id}`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
  });
});
