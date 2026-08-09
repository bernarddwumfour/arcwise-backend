import { describe, it, expect, beforeEach, afterAll } from "vitest";
import request from "supertest";
import { app } from "../../../app.ts";
import { prisma } from "../../../common/prisma.ts";
import {
  resetDb,
  createTestUser,
  issueTestAccessToken,
  createTestReadingPath,
  createTestGuestUser,
} from "./factories.ts";

beforeEach(resetDb);
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

describe("POST /api/admin/login", () => {
  it("rejects the wrong password", async () => {
    const { user } = await createTestUser({ isStaff: true });

    const res = await request(app).post("/api/admin/login").send({ email: user.email, password: "WrongPass1!" });

    expect(res.status).toBe(401);
  });

  it("rejects a non-staff account, even with correct credentials", async () => {
    const { user, password } = await createTestUser({ isStaff: false });

    const res = await request(app).post("/api/admin/login").send({ email: user.email, password });

    expect(res.status).toBe(403);
  });

  it("logs in a staff account", async () => {
    const { user, password } = await createTestUser({ isStaff: true });

    const res = await request(app).post("/api/admin/login").send({ email: user.email, password });

    expect(res.status).toBe(200);
    expect(res.body.data.user.id).toBe(user.id);
    expect(res.body.data.tokens.accessToken).toBeTypeOf("string");
  });
});

describe("Admin read endpoints require staff", () => {
  const endpoints = ["/api/admin/overview", "/api/admin/analytics", "/api/admin/content", "/api/admin/users", "/api/admin/reading-paths"];

  it("401s every endpoint when unauthenticated", async () => {
    for (const endpoint of endpoints) {
      const res = await request(app).get(endpoint);
      expect(res.status).toBe(401);
    }
  });

  it("403s every endpoint for a non-staff user", async () => {
    const { user } = await createTestUser({ isStaff: false });
    const token = await issueTestAccessToken(user.id);

    for (const endpoint of endpoints) {
      const res = await request(app).get(endpoint).set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(403);
    }
  });
});

describe("GET /api/admin/overview", () => {
  it("returns platform counts for a staff user", async () => {
    const { user } = await createTestUser({ isStaff: true });
    const token = await issueTestAccessToken(user.id);
    await createTestReadingPath(user.id, { stepCount: 4 });

    const res = await request(app).get("/api/admin/overview").set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.users).toBe(1);
    expect(res.body.data.staff).toBe(1);
    expect(res.body.data.readingPaths).toBe(1);
    expect(res.body.data.roadmapSteps).toBe(4);
    expect(Array.isArray(res.body.data.aiModels)).toBe(true);
  });

  it("excludes unclaimed guest accounts from users/newUsers counts", async () => {
    const { user } = await createTestUser({ isStaff: true });
    const token = await issueTestAccessToken(user.id);
    await createTestGuestUser();
    await createTestGuestUser();

    const res = await request(app).get("/api/admin/overview").set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.users).toBe(1);
    expect(res.body.data.newUsers).toBe(1);
  });
});

describe("GET /api/admin/users", () => {
  it("lists and filters users", async () => {
    const { user: staff } = await createTestUser({ isStaff: true });
    await createTestUser({ isStaff: false });
    const token = await issueTestAccessToken(staff.id);

    const res = await request(app).get("/api/admin/users?isStaff=true").set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.users).toHaveLength(1);
    expect(res.body.data.users[0].id).toBe(staff.id);
    expect(res.body.data.total).toBe(1);
  });

  it("excludes guest accounts from the user list", async () => {
    const { user: staff } = await createTestUser({ isStaff: true });
    const guest = await createTestGuestUser();
    const token = await issueTestAccessToken(staff.id);

    const res = await request(app).get("/api/admin/users").set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.users.map((u: { id: string }) => u.id)).not.toContain(guest.id);
    expect(res.body.data.total).toBe(1);
  });
});

describe("PATCH /api/admin/users/:id/staff", () => {
  it("rejects removing your own staff access", async () => {
    const { user } = await createTestUser({ isStaff: true, isAdmin: true });
    const token = await issueTestAccessToken(user.id);

    const res = await request(app)
      .patch(`/api/admin/users/${user.id}/staff`)
      .set("Authorization", `Bearer ${token}`)
      .send({ isStaff: false });

    expect(res.status).toBe(422);
    expect(res.body.errors.isStaff[0]).toMatch(/cannot remove your own staff access/i);

    const stillStaff = await prisma.user.findUnique({ where: { id: user.id } });
    expect(stillStaff?.isStaff).toBe(true);
  });

  it("grants staff access to another user", async () => {
    const { user: actor } = await createTestUser({ isStaff: true, isAdmin: true });
    const { user: target } = await createTestUser({ isStaff: false });
    const token = await issueTestAccessToken(actor.id);

    const res = await request(app)
      .patch(`/api/admin/users/${target.id}/staff`)
      .set("Authorization", `Bearer ${token}`)
      .send({ isStaff: true });

    expect(res.status).toBe(200);
    expect(res.body.data.isStaff).toBe(true);
  });

  it("422s for an unknown user id", async () => {
    const { user: actor } = await createTestUser({ isStaff: true, isAdmin: true });
    const token = await issueTestAccessToken(actor.id);

    const res = await request(app)
      .patch("/api/admin/users/00000000-0000-0000-0000-000000000000/staff")
      .set("Authorization", `Bearer ${token}`)
      .send({ isStaff: false });

    expect(res.status).toBe(422);
  });

  it("422s when isStaff is not a boolean", async () => {
    const { user: actor } = await createTestUser({ isStaff: true, isAdmin: true });
    const { user: target } = await createTestUser({ isStaff: false });
    const token = await issueTestAccessToken(actor.id);

    const res = await request(app)
      .patch(`/api/admin/users/${target.id}/staff`)
      .set("Authorization", `Bearer ${token}`)
      .send({ isStaff: "yes" });

    expect(res.status).toBe(422);
  });
});

describe("System-admin-only routes", () => {
  const adminOnlyGetEndpoints = ["/api/admin/logs", "/api/admin/logs/stats"];

  it("403s a staff (non-admin) token on logs endpoints and the staff-promote route", async () => {
    const { user: staff } = await createTestUser({ isStaff: true, isAdmin: false });
    const { user: target } = await createTestUser({ isStaff: false });
    const token = await issueTestAccessToken(staff.id);

    for (const endpoint of adminOnlyGetEndpoints) {
      const res = await request(app).get(endpoint).set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(403);
    }

    const patchRes = await request(app)
      .patch(`/api/admin/users/${target.id}/staff`)
      .set("Authorization", `Bearer ${token}`)
      .send({ isStaff: true });
    expect(patchRes.status).toBe(403);
  });

  it("allows a system-admin token on logs endpoints and the staff-promote route", async () => {
    const { user: admin } = await createTestUser({ isStaff: true, isAdmin: true });
    const { user: target } = await createTestUser({ isStaff: false });
    const token = await issueTestAccessToken(admin.id);

    for (const endpoint of adminOnlyGetEndpoints) {
      const res = await request(app).get(endpoint).set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(200);
    }

    const patchRes = await request(app)
      .patch(`/api/admin/users/${target.id}/staff`)
      .set("Authorization", `Bearer ${token}`)
      .send({ isStaff: true });
    expect(patchRes.status).toBe(200);
  });

  it("still allows staff (non-admin) on unaffected admin routes", async () => {
    const { user: staff } = await createTestUser({ isStaff: true, isAdmin: false });
    const token = await issueTestAccessToken(staff.id);

    for (const endpoint of ["/api/admin/overview", "/api/admin/users"]) {
      const res = await request(app).get(endpoint).set("Authorization", `Bearer ${token}`);
      expect(res.status).toBe(200);
    }
  });
});

describe("GET /api/admin/reading-paths/:id", () => {
  it("returns a reading path with steps and owner info", async () => {
    const { user: actor } = await createTestUser({ isStaff: true });
    const { user: owner } = await createTestUser({ isStaff: false });
    const token = await issueTestAccessToken(actor.id);
    const path = await createTestReadingPath(owner.id, { stepCount: 2 });

    const res = await request(app).get(`/api/admin/reading-paths/${path.id}`).set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.id).toBe(path.id);
    expect(res.body.data.steps).toHaveLength(2);
    expect(res.body.data.user.email).toBe(owner.email);
  });

  it("404s for an unknown reading path", async () => {
    const { user: actor } = await createTestUser({ isStaff: true });
    const token = await issueTestAccessToken(actor.id);

    const res = await request(app)
      .get("/api/admin/reading-paths/00000000-0000-0000-0000-000000000000")
      .set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(404);
  });
});
