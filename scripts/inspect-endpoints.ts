
import { prisma } from "../lib/prisma";

async function main() {
  const endpoints = await prisma.endpoint.findMany({
    select: {
      id: true,
      url: true,
      description: true,
      createdAt: true,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  console.table(endpoints);
  console.log(`Found ${endpoints.length} endpoints.`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
