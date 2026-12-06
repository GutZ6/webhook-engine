
import { randomUUID } from "node:crypto";
import { prisma } from "../lib/prisma";
import { recoverExpiredJobs } from "../lib/worker";

async function main() {
  console.log("Starting crash recovery test...");

  const endpoint = await prisma.endpoint.create({
    data: {
      url: "https://crash-test.invalid/webhook",
      secret: "local-test-secret",
      description: "CRASH RECOVERY TEST ONLY",
    },
  });

  const oldLeaseToken = randomUUID();
  const expiredLock = new Date(Date.now() - 120_000);

  const job = await prisma.webhookJob.create({
    data: {
      endpointId: endpoint.id,
      event: "worker.crash-recovery.test",
      payload: { message: "Simulated worker crash" },
      status: "PROCESSING",
      attemptCount: 1,
      lockedAt: expiredLock,
      leaseToken: oldLeaseToken,
    },
  });

  console.log("Created abandoned processing job:", job.id);

  const recovery = await recoverExpiredJobs();

  console.log("Recovery operation:", recovery);

  const recovered = await prisma.webhookJob.findUnique({
    where: { id: job.id },
  });

  if (!recovered) {
    throw new Error("Test job disappeared");
  }

  console.log("Recovered job:", {
    status: recovered.status,
    attemptCount: recovered.attemptCount,
    lockedAt: recovered.lockedAt,
    leaseToken: recovered.leaseToken,
    nextRetryAt: recovered.nextRetryAt,
  });

  if (recovered.status !== "PENDING") {
    throw new Error("Expired job was not returned to PENDING");
  }

  if (recovered.lockedAt !== null || recovered.leaseToken !== null) {
    throw new Error("Expired lease was not cleared");
  }

  if (!recovered.nextRetryAt || recovered.nextRetryAt > new Date()) {
    throw new Error("Recovered job is not immediately eligible for retry");
  }

  if (recovered.attemptCount !== 1) {
    throw new Error("Recovery unexpectedly changed the attempt count");
  }

  const attemptCount = await prisma.deliveryAttempt.count({
    where: {
      endpointId: endpoint.id,
      event: "worker.crash-recovery.test",
    },
  });

  if (attemptCount !== 0) {
    throw new Error("Recovery unexpectedly created a delivery attempt");
  }

  console.log("\nPASS: Expired lease recovered.");
  console.log("PASS: Previous lease token cleared.");
  console.log("PASS: Job is eligible for retry.");
  console.log("PASS: No fabricated delivery attempt recorded.");
}

main()
  .catch((error) => {
    console.error("\nFAIL: Crash recovery test:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
