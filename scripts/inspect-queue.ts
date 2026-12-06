
import { prisma } from "../lib/prisma";
import type { Prisma } from "@prisma/client";

async function main() {
  const jobs: Prisma.WebhookJobGetPayload<{
    select: {
      id: true;
      endpointId: true;
      event: true;
      status: true;
      attemptCount: true;
      nextRetryAt: true;
      lockedAt: true;
      createdAt: true;
    };
  }>[] = await prisma.webhookJob.findMany({
    where: {
      event: "user.created",
    },
    orderBy: {
      createdAt: "desc",
    },
    take: 10,
    select: {
      id: true,
      endpointId: true,
      event: true,
      status: true,
      attemptCount: true,
      nextRetryAt: true,
      lockedAt: true,
      createdAt: true,
    },
  });

  console.table(
    jobs.map((job) => ({
      id: job.id,
      endpointId: job.endpointId,
      event: job.event,
      status: job.status,
      attempts: job.attemptCount,
      locked: job.lockedAt !== null,
      createdAt: job.createdAt.toISOString(),
    }))
  );

  console.log(`\nFound ${jobs.length} matching jobs.`);

  if (jobs.length < 3) {
    throw new Error("Expected at least 3 persisted jobs");
  }

  if (jobs.some((job) => job.status !== "PENDING")) {
    throw new Error("Expected all newly queued jobs to be PENDING");
  }

  console.log("PASS: Queue records persisted correctly.");
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
