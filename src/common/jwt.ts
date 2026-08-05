import jwt from "jsonwebtoken";
import { env } from "../config/env.ts";

export interface AccessTokenPayload {
  sub: string;
  tokenVersion: number;
  type: "access";
}

export interface RefreshTokenPayload {
  sub: string;
  tokenVersion: number;
  type: "refresh";
}

// Issued instead of full tokens when login succeeds but MFA is still
// required. Carries only the user id — nothing privileged — and expires
// quickly. This replaces kyrios's approach of sending the raw, guessable
// database user_id back to the client for this step.
export interface MfaPendingTokenPayload {
  sub: string;
  type: "mfa_pending";
}

export function issueTokenPair(userId: string, tokenVersion: number) {
  const accessToken = jwt.sign(
    { sub: userId, tokenVersion, type: "access" } satisfies AccessTokenPayload,
    env.JWT_SECRET,
    { expiresIn: "15m" }
  );
  const refreshToken = jwt.sign(
    { sub: userId, tokenVersion, type: "refresh" } satisfies RefreshTokenPayload,
    env.JWT_REFRESH_SECRET,
    { expiresIn: "7d" }
  );
  return { accessToken, refreshToken };
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const payload = jwt.verify(token, env.JWT_SECRET) as AccessTokenPayload;
  if (payload.type !== "access") throw new Error("Invalid token type");
  return payload;
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  const payload = jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
  if (payload.type !== "refresh") throw new Error("Invalid token type");
  return payload;
}

export function issueMfaPendingToken(userId: string) {
  return jwt.sign({ sub: userId, type: "mfa_pending" } satisfies MfaPendingTokenPayload, env.JWT_SECRET, {
    expiresIn: "10m",
  });
}

export function verifyMfaPendingToken(token: string): MfaPendingTokenPayload {
  const payload = jwt.verify(token, env.JWT_SECRET) as MfaPendingTokenPayload;
  if (payload.type !== "mfa_pending") throw new Error("Invalid token type");
  return payload;
}
