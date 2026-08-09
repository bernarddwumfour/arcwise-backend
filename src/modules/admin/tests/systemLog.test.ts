import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import { logAction } from "../../../common/systemLog.ts";
import { resetDb, createTestUser, issueTestAccessToken } from "./factories.ts";
import type { Prisma } from "../../../../generated/prisma/client.ts";

beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

// The global systemLog.middleware.ts persists via a fire-and-forget
// logAction() call inside res.on("finish", ...) — by design, so audit
// logging can never delay or fail the real response. That means the write
// may still be in flight when a test's own request Promise resolves; poll
// briefly instead of asserting immediately.
async function waitForLogRow(where: Prisma.SystemLogWhereInput) {
  for (let i = 0; i < 20; i++) {
    const row = await prisma.systemLog.findFirst({ where });
    if (row) return row;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  return null;
}

describe("logAction", () => {
  it("persists a row with the given fields", async () => {
    await logAction({
      severity: "error",
      appName: "test",
      action: "unit_test_action",
      description: "Something went wrong",
      statusCode: 500,
      userId: "abc-123",
      userEmail: "someone@example.com",
      extra: { detail: "extra context" },
    });

    const row = await prisma.systemLog.findFirst({ where: { action: "unit_test_action" } });
    expect(row).not.toBeNull();
    expect(row!.severity).toBe("error");
    expect(row!.appName).toBe("test");
    expect(row!.statusCode).toBe(500);
    expect(row!.userEmail).toBe("someone@example.com");
    expect(row!.extraData).toMatchObject({ detail: "extra context" });
  });

  it("does not persist debug-severity rows", async () => {
    await logAction({
      severity: "debug",
      appName: "test",
      action: "debug_only_action",
      description: "Should not be stored",
      statusCode: 0,
    });

    const row = await prisma.systemLog.findFirst({ where: { action: "debug_only_action" } });
    expect(row).toBeNull();
  });

  it("coerces an Error inside extra instead of failing to serialize", async () => {
    await expect(
      logAction({
        severity: "error",
        appName: "test",
        action: "error_extra_action",
        description: "Had an error object in extra",
        statusCode: 500,
        extra: { err: new Error("boom") },
      }),
    ).resolves.not.toThrow();

    const row = await prisma.systemLog.findFirst({ where: { action: "error_extra_action" } });
    expect(row).not.toBeNull();
    expect((row!.extraData as Record<string, unknown>).err).toBe("boom");
  });
});

describe("global mutating-request logging", () => {
  it("logs a POST request made through the app", async () => {
    await request(app).post("/api/users/register").send({
      email: "logged-signup@example.com",
      password: "Sup3r$ecret",
      displayName: "Logged Signup",
    });

    const row = await waitForLogRow({ path: "/api/users/register", method: "POST" });
    expect(row).not.toBeNull();
    expect(row!.appName).toBe("users");
    expect(row!.statusCode).toBe(201);
    expect(row!.severity).toBe("info");
  });

  it("logs a failed mutating request as warning/error severity", async () => {
    await request(app).post("/api/users/register").send({
      email: "not-an-email",
      password: "weak",
      displayName: "X",
    });

    const row = await waitForLogRow({ path: "/api/users/register", method: "POST", statusCode: 422 });
    expect(row).not.toBeNull();
    expect(row!.severity).toBe("warning");
  });

  it("does not log GET requests", async () => {
    const { user } = await createTestUser({ isStaff: true });
    const token = await issueTestAccessToken(user.id);
    await request(app).get("/api/admin/overview").set("Authorization", `Bearer ${token}`);

    // Give any (incorrect) fire-and-forget write a moment to land, then
    // confirm nothing did.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const row = await prisma.systemLog.findFirst({ where: { method: "GET" } });
    expect(row).toBeNull();
  });
});

describe("GET /api/admin/logs", () => {
  it("requires staff access", async () => {
    const { user } = await createTestUser({ isStaff: false });
    const token = await issueTestAccessToken(user.id);

    const res = await request(app).get("/api/admin/logs").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(403);
  });

  it("lists and filters logs by severity and app", async () => {
    const { user } = await createTestUser({ isStaff: true, isAdmin: true });
    const token = await issueTestAccessToken(user.id);

    await logAction({ severity: "error", appName: "users", action: "a", description: "d1", statusCode: 500 });
    await logAction({ severity: "info", appName: "admin", action: "b", description: "d2", statusCode: 200 });

    const res = await request(app)
      .get("/api/admin/logs?severity=error&appName=users")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(1);
    expect(res.body.data.logs[0].description).toBe("d1");
  });
});

describe("GET /api/admin/logs/:id", () => {
  it("returns a single log entry", async () => {
    const { user } = await createTestUser({ isStaff: true, isAdmin: true });
    const token = await issueTestAccessToken(user.id);
    await logAction({ severity: "info", appName: "users", action: "a", description: "d1", statusCode: 200 });
    const stored = await prisma.systemLog.findFirstOrThrow({ where: { action: "a" } });

    const res = await request(app)
      .get(`/api/admin/logs/${stored.id}`)
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(stored.id);
  });

  it("404s for a missing log", async () => {
    const { user } = await createTestUser({ isStaff: true, isAdmin: true });
    const token = await issueTestAccessToken(user.id);

    const res = await request(app)
      .get("/api/admin/logs/00000000-0000-0000-0000-000000000000")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
  });
});

describe("GET /api/admin/logs/stats", () => {
  it("returns severity/app breakdown and error rate", async () => {
    const { user } = await createTestUser({ isStaff: true, isAdmin: true });
    const token = await issueTestAccessToken(user.id);

    await logAction({ severity: "info", appName: "users", action: "a", description: "ok", statusCode: 200 });
    await logAction({ severity: "error", appName: "users", action: "b", description: "err", statusCode: 500 });

    const res = await request(app).get("/api/admin/logs/stats").set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(2);
    expect(res.body.data.bySeverity.info).toBe(1);
    expect(res.body.data.bySeverity.error).toBe(1);
    expect(res.body.data.serverErrors).toBe(1);
    expect(res.body.data.errorRate).toBe(50);
  });
});
