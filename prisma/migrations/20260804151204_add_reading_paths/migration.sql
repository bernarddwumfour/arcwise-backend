-- CreateEnum
CREATE TYPE "ReadingPathPurpose" AS ENUM ('academics', 'career_growth', 'research', 'personal');

-- CreateEnum
CREATE TYPE "ReadingPathLevel" AS ENUM ('beginner', 'intermediate', 'advanced');

-- CreateEnum
CREATE TYPE "ReadingPathStatus" AS ENUM ('active', 'archived');

-- CreateTable
CREATE TABLE "ReadingPath" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "topic" TEXT NOT NULL,
    "purpose" "ReadingPathPurpose" NOT NULL,
    "level" "ReadingPathLevel" NOT NULL,
    "wantSummaries" BOOLEAN NOT NULL DEFAULT false,
    "wantFlashcards" BOOLEAN NOT NULL DEFAULT false,
    "wantQuizzes" BOOLEAN NOT NULL DEFAULT false,
    "status" "ReadingPathStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ReadingPath_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RoadmapStep" (
    "id" TEXT NOT NULL,
    "readingPathId" TEXT NOT NULL,
    "orderIndex" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RoadmapStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ReadingPath_userId_idx" ON "ReadingPath"("userId");

-- CreateIndex
CREATE INDEX "RoadmapStep_readingPathId_idx" ON "RoadmapStep"("readingPathId");

-- AddForeignKey
ALTER TABLE "ReadingPath" ADD CONSTRAINT "ReadingPath_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RoadmapStep" ADD CONSTRAINT "RoadmapStep_readingPathId_fkey" FOREIGN KEY ("readingPathId") REFERENCES "ReadingPath"("id") ON DELETE CASCADE ON UPDATE CASCADE;

