import { describe, it, expect, beforeEach, afterAll, afterEach } from "vitest";
import bcrypt from "bcryptjs";
import { prisma } from "../prisma.ts";
import { env } from "../../config/env.ts";
import { seedSystemAdmins } from "../adminSeed.ts";

async function resetDb() {
  await prisma.user.deleteMany();
}

beforeEach(resetDb);
afterEach(() => {
  env.ADMIN_EMAILS = undefined;
  env.ADMIN_PASSWORDS = undefined;
});
afterAll(async () => {
  await resetDb();
  await prisma.$disconnect();
});

const GOOD_PASSWORD_A = "Sup3r$ecretA";
const GOOD_PASSWORD_B = "Sup3r$ecretB";

describe("seedSystemAdmins", () => {
  it("seeds multiple admins from comma-separated env-shaped input", async () => {
    env.ADMIN_EMAILS = "admin1@test.com, admin2@test.com";
    env.ADMIN_PASSWORDS = `${GOOD_PASSWORD_A}, ${GOOD_PASSWORD_B}`;

    await seedSystemAdmins();

    const admin1 = await prisma.user.findUnique({ where: { email: "admin1@test.com" } });
    const admin2 = await prisma.user.findUnique({ where: { email: "admin2@test.com" } });
    expect(admin1?.isAdmin).toBe(true);
    expect(admin1?.isStaff).toBe(true);
    expect(admin2?.isAdmin).toBe(true);
    expect(admin2?.isStaff).toBe(true);
  });

  it("re-syncs the password on a later run without touching a human-set displayName", async () => {
    env.ADMIN_EMAILS = "admin@test.com";
    env.ADMIN_PASSWORDS = GOOD_PASSWORD_A;
    await seedSystemAdmins();

    await prisma.user.update({
      where: { email: "admin@test.com" },
      data: { displayName: "Custom Name" },
    });

    env.ADMIN_PASSWORDS = GOOD_PASSWORD_B;
    await seedSystemAdmins();

    const admin = await prisma.user.findUnique({ where: { email: "admin@test.com" } });
    expect(admin?.displayName).toBe("Custom Name");
    expect(await bcrypt.compare(GOOD_PASSWORD_B, admin!.passwordHash!)).toBe(true);
    expect(await bcrypt.compare(GOOD_PASSWORD_A, admin!.passwordHash!)).toBe(false);
  });

  it("seeds nobody when the email/password lists have different lengths", async () => {
    env.ADMIN_EMAILS = "admin1@test.com, admin2@test.com";
    env.ADMIN_PASSWORDS = GOOD_PASSWORD_A;

    await seedSystemAdmins();

    const count = await prisma.user.count();
    expect(count).toBe(0);
  });

  it("skips only the entry with an invalid password, seeding the rest", async () => {
    env.ADMIN_EMAILS = "admin1@test.com, admin2@test.com";
    env.ADMIN_PASSWORDS = `weak, ${GOOD_PASSWORD_B}`;

    await seedSystemAdmins();

    const admin1 = await prisma.user.findUnique({ where: { email: "admin1@test.com" } });
    const admin2 = await prisma.user.findUnique({ where: { email: "admin2@test.com" } });
    expect(admin1).toBeNull();
    expect(admin2?.isAdmin).toBe(true);
  });

  it("leaves an admin no longer present in the list untouched", async () => {
    env.ADMIN_EMAILS = "admin1@test.com, admin2@test.com";
    env.ADMIN_PASSWORDS = `${GOOD_PASSWORD_A}, ${GOOD_PASSWORD_B}`;
    await seedSystemAdmins();

    env.ADMIN_EMAILS = "admin2@test.com";
    env.ADMIN_PASSWORDS = GOOD_PASSWORD_B;
    await seedSystemAdmins();

    const admin1 = await prisma.user.findUnique({ where: { email: "admin1@test.com" } });
    expect(admin1?.isAdmin).toBe(true);
    expect(admin1?.isStaff).toBe(true);
  });

  it("is a no-op when neither env var is set", async () => {
    await seedSystemAdmins();
    const count = await prisma.user.count();
    expect(count).toBe(0);
  });
});
