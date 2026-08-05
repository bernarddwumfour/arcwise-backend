-- CreateEnum
CREATE TYPE "MfaMethod" AS ENUM ('app', 'email');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "mfaBackupCodeHashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "mfaEmailVerified" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mfaEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mfaFailedAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "mfaLockedUntil" TIMESTAMP(3),
ADD COLUMN     "mfaMethod" "MfaMethod",
ADD COLUMN     "mfaSecret" TEXT,
ALTER COLUMN "passwordHash" DROP NOT NULL;

