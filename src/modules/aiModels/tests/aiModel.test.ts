import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import { resetDb, createTestUser, issueTestAccessToken, seedAiModels } from "./factories.ts";

beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

describe("GET /api/ai-models", () => {
  it("requires authentication", async () => {
    const res = await request(app).get("/api/ai-models");
    expect(res.status).toBe(401);
  });

  it("rejects non-staff users", async () => {
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);

    const res = await request(app).get("/api/ai-models").set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(403);
  });

  it("lists all provider rows with hasApiKey reflecting env state", async () => {
    await seedAiModels();
    const user = await createTestUser({ isStaff: true });
    const token = await issueTestAccessToken(user.id);

    const res = await request(app).get("/api/ai-models").set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(4);
    const byProvider = Object.fromEntries(res.body.data.map((m: { provider: string; hasApiKey: boolean; isActive: boolean }) => [m.provider, m]));
    expect(byProvider.anthropic.hasApiKey).toBe(true); // fake keys set in .env.test
    expect(byProvider.anthropic.isActive).toBe(true);
    expect(byProvider.openai.hasApiKey).toBe(true);
    expect(byProvider.google.hasApiKey).toBe(false); // no fake key configured for google
    expect(byProvider.deepseek.hasApiKey).toBe(false);
    expect(byProvider.anthropic.key).toBeUndefined();
  });
});

describe("POST /api/ai-models/:id/activate", () => {
  it("rejects non-staff users", async () => {
    const { openai } = await seedAiModels();
    const user = await createTestUser();
    const token = await issueTestAccessToken(user.id);

    const res = await request(app).post(`/api/ai-models/${openai.id}/activate`).set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(403);
  });

  it("404s for an unknown id", async () => {
    const user = await createTestUser({ isStaff: true });
    const token = await issueTestAccessToken(user.id);

    const res = await request(app)
      .post("/api/ai-models/00000000-0000-0000-0000-000000000000/activate")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
  });

  it("rejects activating a provider with no configured API key", async () => {
    const { google } = await seedAiModels();
    const user = await createTestUser({ isStaff: true });
    const token = await issueTestAccessToken(user.id);

    const res = await request(app).post(`/api/ai-models/${google.id}/activate`).set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(400);
    const googleRow = await prisma.aiModel.findUnique({ where: { id: google.id } });
    expect(googleRow?.isActive).toBe(false);
  });

  it("activates a provider with a configured key and deactivates the previous one", async () => {
    const { anthropic, openai } = await seedAiModels();
    const user = await createTestUser({ isStaff: true });
    const token = await issueTestAccessToken(user.id);

    const res = await request(app).post(`/api/ai-models/${openai.id}/activate`).set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.isActive).toBe(true);
    expect(res.body.data.provider).toBe("openai");

    const rows = await prisma.aiModel.findMany();
    const activeRows = rows.filter((r) => r.isActive);
    expect(activeRows).toHaveLength(1);
    expect(activeRows[0]?.id).toBe(openai.id);

    const anthropicRow = await prisma.aiModel.findUnique({ where: { id: anthropic.id } });
    expect(anthropicRow?.isActive).toBe(false);
  });
});
