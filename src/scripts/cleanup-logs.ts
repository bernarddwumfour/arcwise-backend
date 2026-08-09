// Deletes SystemLog rows older than a retention cutoff. Needs a scheduler
// (e.g. a Render Cron Job) to actually run on a cadence once deployed —
// that provisioning step is a dashboard action outside this repo, not done
// here. Usage: npm run logs:cleanup -- --days 30 [--dry-run]
import { prisma } from "../common/prisma.ts";

const args = process.argv.slice(2);
const daysArgIndex = args.indexOf("--days");
const days = daysArgIndex !== -1 ? Number.parseInt(args[daysArgIndex + 1] ?? "", 10) : 30;
const dryRun = args.includes("--dry-run");

if (!Number.isFinite(days) || days <= 0) {
  console.error("Usage: npm run logs:cleanup -- --days 30 [--dry-run]");
  process.exitCode = 1;
} else {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const count = await prisma.systemLog.count({ where: { createdAt: { lt: cutoff } } });

  if (dryRun) {
    console.log(`Dry run — would delete ${count} log(s) older than ${days} day(s).`);
  } else if (count === 0) {
    console.log("No old logs to delete.");
  } else {
    await prisma.systemLog.deleteMany({ where: { createdAt: { lt: cutoff } } });
    console.log(`Deleted ${count} log(s) older than ${days} day(s).`);
  }
}

await prisma.$disconnect();
