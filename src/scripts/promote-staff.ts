import { prisma } from "../common/prisma.ts";

const email = process.argv[2]?.toLowerCase().trim();
if (!email) {
  console.error("Usage: npm run staff:promote -- admin@example.com");
  process.exitCode = 1;
} else {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    console.error(`No user found for ${email}. Ask them to register first.`);
    process.exitCode = 1;
  } else {
    await prisma.user.update({
      where: { id: user.id },
      data: { isStaff: true },
    });
    console.log(`${email} now has staff access.`);
  }
}

await prisma.$disconnect();
