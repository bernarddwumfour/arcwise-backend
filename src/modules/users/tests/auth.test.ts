import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import { resetDb, createTestUser, issueTestAccessToken } from "./factories.ts";

beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

describe("POST /api/users/register", () => {
  it("creates a user and returns tokens", async () => {
    const res = await request(app).post("/api/users/register").send({
      email: "new@example.com",
      password: "Sup3r$ecret",
      displayName: "New User",
    });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data.user.email).toBe("new@example.com");
    expect(res.body.data.user.emailVerified).toBe(false);
    expect(res.body.data.tokens.accessToken).toBeTypeOf("string");
    expect(res.body.data.tokens.refreshToken).toBeTypeOf("string");
  });

  it("rejects a weak password", async () => {
    const res = await request(app).post("/api/users/register").send({
      email: "weak@example.com",
      password: "weak",
      displayName: "Weak",
    });

    expect(res.status).toBe(422);
    expect(res.body.success).toBe(false);
    expect(res.body.errors.password).toBeDefined();
  });

  it("rejects a duplicate email", async () => {
    await createTestUser({ email: "dup@example.com" });

    const res = await request(app).post("/api/users/register").send({
      email: "dup@example.com",
      password: "Sup3r$ecret",
      displayName: "Dup",
    });

    expect(res.status).toBe(422);
    expect(res.body.errors.email[0]).toMatch(/already exists/);
  });
});

describe("POST /api/users/login", () => {
  it("logs in with correct credentials", async () => {
    const { user, password } = await createTestUser({ email: "login@example.com" });

    const res = await request(app).post("/api/users/login").send({ email: user.email, password });

    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(user.id);
  });

  it("rejects the wrong password", async () => {
    const { user } = await createTestUser({ email: "wrong@example.com" });

    const res = await request(app).post("/api/users/login").send({ email: user.email, password: "WrongPass1!" });

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid email or password");
  });

  it("rejects a nonexistent email with the same generic message", async () => {
    const res = await request(app).post("/api/users/login").send({ email: "nobody@example.com", password: "whatever" });

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Invalid email or password");
  });
});

describe("GET /api/users/profile", () => {
  it("returns the authenticated user", async () => {
    const { user } = await createTestUser();
    const accessToken = await issueTestAccessToken(user.id, user.tokenVersion);

    const res = await request(app).get("/api/users/profile").set("Authorization", `Bearer ${accessToken}`);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(user.id);
  });

  it("rejects a missing token", async () => {
    const res = await request(app).get("/api/users/profile");
    expect(res.status).toBe(401);
  });

  it("rejects a stale token after tokenVersion changes (e.g. logout)", async () => {
    const { user } = await createTestUser();
    const accessToken = await issueTestAccessToken(user.id, user.tokenVersion);
    await prisma.user.update({ where: { id: user.id }, data: { tokenVersion: { increment: 1 } } });

    const res = await request(app).get("/api/users/profile").set("Authorization", `Bearer ${accessToken}`);

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Token has been revoked");
  });
});

describe("POST /api/users/refresh-token", () => {
  it("rotates tokens and invalidates the old refresh token", async () => {
    const { user, password } = await createTestUser({ email: "refresh@example.com" });
    const loginRes = await request(app).post("/api/users/login").send({ email: user.email, password });
    const { refreshToken } = loginRes.body.data.tokens;

    const refreshRes = await request(app).post("/api/users/refresh-token").send({ refreshToken });
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBeTypeOf("string");

    const reuseRes = await request(app).post("/api/users/refresh-token").send({ refreshToken });
    expect(reuseRes.status).toBe(401);
  });
});
