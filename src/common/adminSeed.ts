import bcrypt from "bcryptjs";
import { prisma } from "./prisma.ts";
import { logger } from "./logger.ts";
import { env } from "../config/env.ts";
import { passwordSchema } from "../modules/users/schemas/auth.schemas.ts";
import { BCRYPT_ROUNDS } from "../modules/users/services/auth.service.ts";

// Bootstraps/reconciles system-admin accounts from ADMIN_EMAILS /
// ADMIN_PASSWORDS on every server boot (including redeploys) — this is the
// only way isAdmin gets granted right now, deliberately: there's no
// promotion UI for it, so this env-driven path has to be trustworthy on
// its own.
//
// INVARIANT (load-bearing, do not weaken): this function only ever
// upserts the exact emails present in ADMIN_EMAILS right now. It never
// queries for or modifies any other row, and never revokes isAdmin from
// an account that's been removed from the list — there's no in-app undo
// for that, so silent automated demotion would be a real footgun.
export async function seedSystemAdmins() {
  const emailsRaw = env.ADMIN_EMAILS?.trim();
  const passwordsRaw = env.ADMIN_PASSWORDS?.trim();

  if (!emailsRaw && !passwordsRaw) return;
  if (!emailsRaw || !passwordsRaw) {
    logger.warn(
      "ADMIN_EMAILS and ADMIN_PASSWORDS must both be set to seed system admins — skipping",
    );
    return;
  }

  const emails = emailsRaw
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
  const passwords = passwordsRaw.split(",").map((password) => password.trim());

  if (emails.length !== passwords.length) {
    logger.error(
      { emailCount: emails.length, passwordCount: passwords.length },
      "ADMIN_EMAILS and ADMIN_PASSWORDS have a different number of entries — cannot safely pair them, skipping admin seed entirely",
    );
    return;
  }

  for (let i = 0; i < emails.length; i++) {
    const email = emails[i]!;
    const password = passwords[i]!;

    const check = passwordSchema.safeParse(password);
    if (!check.success) {
      logger.error(
        { email },
        "Skipping system admin seed — this ADMIN_PASSWORDS entry does not meet password requirements",
      );
      continue;
    }

    try {
      const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
      await prisma.user.upsert({
        where: { email },
        create: {
          email,
          passwordHash,
          displayName: "System Admin",
          isAdmin: true,
          isStaff: true,
          emailVerified: true,
        },
        // Deliberately narrow — only the fields this seed step owns.
        // Anything a human may have customized since (displayName,
        // avatarConfig, timezone, ...) is left alone.
        update: {
          passwordHash,
          isAdmin: true,
          isStaff: true,
        },
      });
      logger.info({ email }, "System admin account synced from env");
    } catch (err) {
      logger.error({ err, email }, "Failed to seed system admin account");
    }
  }
}
