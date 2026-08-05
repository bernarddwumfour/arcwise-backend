ALTER TABLE "User"
ADD COLUMN "generalReadingDays" TEXT[] NOT NULL
DEFAULT ARRAY['monday', 'tuesday', 'wednesday', 'thursday', 'friday']::TEXT[];
