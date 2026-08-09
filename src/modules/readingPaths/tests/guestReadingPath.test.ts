import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import { resetDb, createTestGuestUser, issueTestAccessToken } from "./factories.ts";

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

function payload(overrides: Record<string, unknown> = {}) {
  return {
    topic: "Distributed systems",
    purpose: "career_growth",
    level: "intermediate",
    ...overrides,
  };
}

beforeEach(() => {
  mockGenerateStructured.mockReset();
  mockGenerateStructured.mockImplementation(async ({ schema }) => {
    if (schema.name === "validateLessonContent") return { content: "A".repeat(600) };
    return Array.from({ length: 5 }, (_, i) => ({
      title: `Step ${i + 1}`,
      description: "Do the thing.",
    }));
  });
  mockStreamText.mockReset();
});
beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

describe("POST /api/reading-paths/guest", () => {
  it("creates a guest session with lesson 1 generated and lessons 2+ locked", async () => {
    const res = await request(app).post("/api/reading-paths/guest").send(payload());

    expect(res.status).toBe(201);
    expect(res.body.data.user.isGuest).toBe(true);
    expect(res.body.data.tokens.accessToken).toBeTypeOf("string");
    expect(res.body.data.tokens.refreshToken).toBeTypeOf("string");
    const steps = res.body.data.readingPath.steps;
    expect(steps).toHaveLength(5);
    expect(steps[0].hasContent).toBe(true);
    expect(steps[0].isLocked).toBe(false);
    expect(steps[1].hasContent).toBe(false);
    expect(steps[1].isLocked).toBe(true);
  });

  it("rejects a missing topic", async () => {
    const res = await request(app)
      .post("/api/reading-paths/guest")
      .send(payload({ topic: "" }));
    expect(res.status).toBe(422);
  });
});

describe("guest lesson lock enforcement", () => {
  it("returns 400 (not 403) when a guest requests a locked lesson directly", async () => {
    const guest = await createTestGuestUser();
    const token = await issueTestAccessToken(guest.id);
    mockGenerateStructured.mockResolvedValueOnce(
      Array.from({ length: 3 }, (_, i) => ({
        title: `Step ${i + 1}`,
        description: "Do the thing.",
      })),
    );
    const createRes = await request(app)
      .post("/api/reading-paths")
      .set("Authorization", `Bearer ${token}`)
      .send(payload());
    const lockedStepId = createRes.body.data.steps[1].id;

    mockGenerateStructured.mockClear();
    const res = await request(app)
      .post(`/api/reading-paths/${createRes.body.data.id}/steps/${lockedStepId}/content`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Sign up to unlock this lesson");
    expect(mockGenerateStructured).not.toHaveBeenCalled();

    // The guest's session must still be valid after a 400 — a 403 here
    // would make SecurityAxios wipe the guest's only credential.
    const followUp = await request(app)
      .get(`/api/reading-paths/${createRes.body.data.id}`)
      .set("Authorization", `Bearer ${token}`);
    expect(followUp.status).toBe(200);
  });
});

describe("guest reading path rate limiting", () => {
  it("blocks guest creation after repeated requests from the same IP", async () => {
    let limited: { status: number; body: { message: string } } | undefined;
    for (let i = 0; i < 20 && !limited; i++) {
      const res = await request(app).post("/api/reading-paths/guest").send(payload());
      if (res.status === 400 && res.body.message?.includes("Too many reading paths")) {
        limited = res;
      }
    }
    expect(limited).toBeDefined();
  });
});
