import crypto from "node:crypto";
import { prisma } from "../../../common/prisma.ts";
import { issueTokenPair } from "../../../common/jwt.ts";
import { createReadingPath, generateRoadmapStepContent } from "./readingPath.service.ts";
import { getReadingPathForUser } from "../selectors/readingPath.selectors.ts";
import type {
  ReadingPathPurpose,
  ReadingPathLevel,
} from "../../../../generated/prisma/enums.ts";

// Creates a throwaway guest User + a reading path in one call, and eagerly
// generates lesson 1's content so the visitor has something to read
// immediately — see assertLessonUnlocked in readingPath.service.ts for how
// lessons 2+ stay locked until this account is claimed via signup/login.
export async function createGuestReadingPath(input: {
  topic: string;
  purpose: ReadingPathPurpose;
  level: ReadingPathLevel;
  wantSummaries: boolean;
  wantFlashcards: boolean;
  wantQuizzes: boolean;
  readingDays: string[];
  minutesPerReadingDay: number;
}) {
  // .local is IETF-reserved (RFC 6762) and never delegable — no real signup
  // can ever collide with this placeholder.
  const guest = await prisma.user.create({
    data: {
      email: `guest+${crypto.randomUUID()}@myupskill.local`,
      displayName: "Guest Reader",
      passwordHash: null,
      emailVerified: true,
      isGuest: true,
    },
  });

  const readingPath = await createReadingPath({ userId: guest.id, ...input });
  const firstStep = readingPath.steps[0];
  if (firstStep) {
    await generateRoadmapStepContent({
      userId: guest.id,
      pathId: readingPath.id,
      stepId: firstStep.id,
      isGuest: true,
    });
  }

  // Re-fetch so the response reflects lesson 1's generated content, not the
  // pre-generation snapshot returned by createReadingPath.
  const refreshed = await getReadingPathForUser(readingPath.id, guest.id);
  const tokens = issueTokenPair(guest.id, guest.tokenVersion);
  return { user: guest, tokens, readingPath: refreshed! };
}
