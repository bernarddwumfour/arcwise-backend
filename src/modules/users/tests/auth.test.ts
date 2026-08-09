import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import { emailClient } from "../../../common/integrations/EmailClient.ts";
import {
  resetDb,
  createTestUser,
  issueTestAccessToken,
  issueTestRefreshToken,
  createTestGuestUser,
} from "./factories.ts";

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

  it("still succeeds and returns tokens even if the verification email fails to send", async () => {
    const spy = vi
      .spyOn(emailClient, "sendVerificationEmail")
      .mockRejectedValueOnce(new Error("Resend is down"));

    const res = await request(app).post("/api/users/register").send({
      email: "email-fails@example.com",
      password: "Sup3r$ecret",
      displayName: "Email Fails",
    });

    expect(res.status).toBe(201);
    expect(res.body.data.tokens.accessToken).toBeTypeOf("string");
    const dbUser = await prisma.user.findUnique({ where: { email: "email-fails@example.com" } });
    expect(dbUser).not.toBeNull();

    spy.mockRestore();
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

describe("login lockout", () => {
  it("locks the account after 5 failed attempts", async () => {
    const { user } = await createTestUser({ email: "lockout-a@example.com" });

    let res;
    for (let i = 0; i < 5; i++) {
      res = await request(app)
        .post("/api/users/login")
        .send({ email: user.email, password: "WrongPass1!" });
    }

    expect(res!.status).toBe(401);
    expect(res!.body.message).toBe("Too many failed attempts. Try again later.");

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(dbUser.loginFailedAttempts).toBe(0);
    expect(dbUser.loginLockedUntil).not.toBeNull();
  });

  it("rejects even the correct password while locked", async () => {
    const { user, password } = await createTestUser({ email: "lockout-b@example.com" });
    for (let i = 0; i < 5; i++) {
      await request(app).post("/api/users/login").send({ email: user.email, password: "WrongPass1!" });
    }

    const res = await request(app).post("/api/users/login").send({ email: user.email, password });

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Too many failed attempts. Try again later.");
  });

  it("shares the lockout between /users/login and /admin/login on the same account", async () => {
    const { user, password } = await createTestUser({ email: "lockout-c@example.com" });
    await prisma.user.update({ where: { id: user.id }, data: { isStaff: true } });
    for (let i = 0; i < 5; i++) {
      await request(app).post("/api/users/login").send({ email: user.email, password: "WrongPass1!" });
    }

    const res = await request(app).post("/api/admin/login").send({ email: user.email, password });

    expect(res.status).toBe(401);
    expect(res.body.message).toBe("Too many failed attempts. Try again later.");
  });

  it("resets the counter after a successful login below the threshold", async () => {
    const { user, password } = await createTestUser({ email: "lockout-d@example.com" });
    await request(app).post("/api/users/login").send({ email: user.email, password: "WrongPass1!" });
    await request(app).post("/api/users/login").send({ email: user.email, password: "WrongPass1!" });

    const res = await request(app).post("/api/users/login").send({ email: user.email, password });
    expect(res.status).toBe(200);

    const dbUser = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(dbUser.loginFailedAttempts).toBe(0);
    expect(dbUser.loginLockedUntil).toBeNull();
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

describe("guest reading path claim on signup/login", () => {
  it("transfers a guest's reading path and deletes the guest on signup", async () => {
    const guest = await createTestGuestUser();
    const path = await prisma.readingPath.create({
      data: { userId: guest.id, topic: "Rust", purpose: "personal", level: "beginner" },
    });
    const claimToken = await issueTestRefreshToken(guest.id, guest.tokenVersion);

    const res = await request(app).post("/api/users/register").send({
      email: "claimer@example.com",
      password: "Sup3r$ecret",
      displayName: "Claimer",
      claimToken,
    });

    expect(res.status).toBe(201);
    const transferred = await prisma.readingPath.findUniqueOrThrow({ where: { id: path.id } });
    expect(transferred.userId).toBe(res.body.data.user.id);
    expect(await prisma.user.findUnique({ where: { id: guest.id } })).toBeNull();
  });

  it("transfers a guest's reading path to a different pre-existing account on login", async () => {
    const guest = await createTestGuestUser();
    const path = await prisma.readingPath.create({
      data: { userId: guest.id, topic: "Go", purpose: "personal", level: "beginner" },
    });
    const claimToken = await issueTestRefreshToken(guest.id, guest.tokenVersion);
    const { user, password } = await createTestUser({ email: "existing@example.com" });

    const res = await request(app)
      .post("/api/users/login")
      .send({ email: user.email, password, claimToken });

    expect(res.status).toBe(200);
    const transferred = await prisma.readingPath.findUniqueOrThrow({ where: { id: path.id } });
    expect(transferred.userId).toBe(user.id);
    expect(await prisma.user.findUnique({ where: { id: guest.id } })).toBeNull();
  });

  it("succeeds normally when claimToken is missing, expired, foreign, or already claimed", async () => {
    const missing = await request(app).post("/api/users/register").send({
      email: "no-claim@example.com",
      password: "Sup3r$ecret",
      displayName: "NoClaim",
    });
    expect(missing.status).toBe(201);

    const foreign = await request(app).post("/api/users/register").send({
      email: "foreign-claim@example.com",
      password: "Sup3r$ecret",
      displayName: "ForeignClaim",
      claimToken: "not-a-real-token",
    });
    expect(foreign.status).toBe(201);

    const guest = await createTestGuestUser();
    const claimToken = await issueTestRefreshToken(guest.id, guest.tokenVersion);
    const first = await request(app).post("/api/users/register").send({
      email: "first-claim@example.com",
      password: "Sup3r$ecret",
      displayName: "FirstClaim",
      claimToken,
    });
    expect(first.status).toBe(201);

    const second = await request(app).post("/api/users/register").send({
      email: "second-claim@example.com",
      password: "Sup3r$ecret",
      displayName: "SecondClaim",
      claimToken,
    });
    expect(second.status).toBe(201);
  });
});
