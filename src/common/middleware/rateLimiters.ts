import rateLimit from "express-rate-limit";
import { ApiResponse } from "../ApiResponse.ts";

// Guards the only AI-generation endpoint reachable without a login — bounds
// the anonymous-abuse/cost surface of the guest reading-path flow.
export const guestReadingPathLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req, res) =>
    ApiResponse.badRequest(
      res,
      "Too many reading paths started from this network today ,login or try again tomorrow.",
    ),
});

// Defense in depth alongside the per-account lockout in auth.service.ts's
// authenticateUser — the lockout protects one account regardless of source
// (the primary defense against a targeted attack), this bounds how fast one
// IP can hit login at all (blunts credential stuffing spread across many
// accounts, which per-account lockout alone doesn't stop). Shared between
// POST /users/login and POST /admin/login — same threat, same bucket.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req, res) =>
    ApiResponse.badRequest(res, "Too many attempts from this network. Try again later."),
});

// Separate from loginLimiter — signup spam and login brute-forcing are
// different threats and don't need to share a budget. Applied to
// POST /users/register.
export const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 15,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req, res) =>
    ApiResponse.badRequest(res, "Too many attempts from this network. Try again later."),
});

// Prevents email-bombing a victim's inbox via password-reset-request,
// resend-verification, or MFA email-code send — none of these require the
// requester to already be authenticated.
export const emailActionLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (_req, res) =>
    ApiResponse.badRequest(res, "Too many requests. Try again in a bit."),
});

// Bounds real AI-provider cost per authenticated account — every other
// limiter here is IP-keyed, but a shared/NAT'd IP would otherwise let one
// bad actor's account starve everyone else behind the same address, and an
// IP key does nothing to bound a single account hammering the API from many
// IPs. Applied as ONE shared bucket across every AI-generation endpoint
// (create path, lesson content + stream, flashcards, quiz, summary) so a
// user can't multiply their budget by spreading calls across endpoints.
// 40/hour is a starting default, not a tuned number — adjust as real usage
// patterns emerge.
export const aiGenerationLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 40,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  keyGenerator: (req) => req.user!.id,
  handler: (_req, res) =>
    ApiResponse.badRequest(
      res,
      "You've hit the hourly limit for generating content. Try again later.",
    ),
});
