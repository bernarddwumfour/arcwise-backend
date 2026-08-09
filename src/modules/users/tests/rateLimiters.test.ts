import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import { resetDb } from "./factories.ts";

beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

// Isolated from auth.test.ts's correctness tests on purpose — this file
// exists purely to prove each IP-based limiter actually trips, without
// sharing its request budget with unrelated login/register assertions.
describe("login/admin-login rate limiting", () => {
  it("blocks further login attempts from the same IP once tripped", async () => {
    // Nonexistent-email attempts fail via authenticateUser's null-user path,
    // which never touches per-account lockout — isolates the IP limiter's
    // own threshold from the separate account-lockout mechanism.
    let limited: { status: number; body: { message: string } } | undefined;
    for (let i = 0; i < 35 && !limited; i++) {
      const res = await request(app)
        .post("/api/users/login")
        .send({ email: `nobody-${i}@example.com`, password: "whatever" });
      if (res.status === 400 && res.body.message?.includes("Too many attempts")) {
        limited = res;
      }
    }
    expect(limited).toBeDefined();
  });
});

describe("register rate limiting", () => {
  // Unlike login (which fails fast on a nonexistent email, no hashing
  // needed), every register attempt does a real bcrypt hash at cost 12 —
  // up to 20 of those can occasionally exceed the global 15s testTimeout
  // under load, so this one gets explicit headroom.
  it(
    "blocks further register attempts from the same IP once tripped",
    async () => {
      let limited: { status: number; body: { message: string } } | undefined;
      for (let i = 0; i < 20 && !limited; i++) {
        const res = await request(app).post("/api/users/register").send({
          email: `spam-${i}@example.com`,
          password: "Sup3r$ecret",
          displayName: "Spam",
        });
        if (res.status === 400 && res.body.message?.includes("Too many attempts")) {
          limited = res;
        }
      }
      expect(limited).toBeDefined();
    },
    30000,
  );
});

describe("email-action rate limiting", () => {
  it("blocks further password-reset requests from the same IP once tripped", async () => {
    let limited: { status: number; body: { message: string } } | undefined;
    for (let i = 0; i < 10 && !limited; i++) {
      const res = await request(app)
        .post("/api/users/password-reset/request")
        .send({ email: `nobody-${i}@example.com` });
      if (res.status === 400 && res.body.message?.includes("Too many requests")) {
        limited = res;
      }
    }
    expect(limited).toBeDefined();
  });
});
