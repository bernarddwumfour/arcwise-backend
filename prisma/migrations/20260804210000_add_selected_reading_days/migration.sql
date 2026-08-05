ALTER TABLE "ReadingPath"
ADD COLUMN "readingDays" TEXT[] NOT NULL
DEFAULT ARRAY['monday', 'tuesday', 'wednesday', 'thursday', 'friday']::TEXT[];
