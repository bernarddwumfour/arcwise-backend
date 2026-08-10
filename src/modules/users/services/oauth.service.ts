import { OAuth2Client } from "google-auth-library";
import { prisma } from "../../../common/prisma.ts";
import { ProviderError } from "../../../common/AppError.ts";
import { logger } from "../../../common/logger.ts";
import { env } from "../../../config/env.ts";
import { getUserByEmail } from "../selectors/user.selectors.ts";

// One client class per external service, per BACKEND-RULES.md §10. Unlike
// kyrios's hand-rolled fetch-the-userinfo-endpoint approach, this verifies
// the id_token's signature via google-auth-library — kyrios requests the
// `openid` scope but never actually checks the id_token it gets back.
export async function googleOAuthLogin(code: string) {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    throw new ProviderError("Google sign-in is not configured");
  }

  const client = new OAuth2Client({
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    // The frontend's GIS code client uses ux_mode: "popup" (see
    // use-google-identity.ts), which mints codes against the special
    // "postmessage" redirect_uri rather than a real URL — the token
    // exchange must use the same value or Google returns redirect_uri_mismatch.
    redirectUri: "postmessage",
  });

  let idToken: string | null | undefined;
  try {
    const { tokens } = await client.getToken(code);
    idToken = tokens.id_token;
  } catch (err) {
    logger.error({ err }, "Google token exchange failed");
    throw new ProviderError("Google sign-in failed");
  }
  if (!idToken) throw new ProviderError("Google sign-in failed");

  let email: string | undefined;
  let givenName: string | undefined;
  let familyName: string | undefined;
  let emailVerified: boolean | undefined;
  try {
    const ticket = await client.verifyIdToken({ idToken, audience: env.GOOGLE_CLIENT_ID });
    const payload = ticket.getPayload();
    email = payload?.email;
    givenName = payload?.given_name;
    familyName = payload?.family_name;
    emailVerified = payload?.email_verified;
  } catch (err) {
    logger.error({ err }, "Google id_token verification failed");
    throw new ProviderError("Google sign-in failed");
  }
  if (!email) throw new ProviderError("Google account has no email");

  const normalizedEmail = email.toLowerCase().trim();
  const existing = await getUserByEmail(normalizedEmail);
  if (existing) return existing;

  // New account — matches kyrios's find-or-create-by-email behavior. No
  // separate "link accounts" step: an existing password account with the
  // same email logs straight in (documented gap, ported as-is — same
  // trust boundary as an unverified email would already imply).
  const displayName = [givenName, familyName].filter(Boolean).join(" ") || normalizedEmail.split("@")[0];
  return prisma.user.create({
    data: {
      email: normalizedEmail,
      passwordHash: null,
      displayName,
      emailVerified: emailVerified ?? true,
      emailVerifiedAt: emailVerified ? new Date() : null,
    },
  });
}
