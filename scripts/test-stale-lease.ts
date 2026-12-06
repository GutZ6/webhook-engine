
import { prisma } from "../lib/prisma";
import { deliverJob } from "../lib/worker";

const TEST_ENDPOINT_ID = "949f0853-e07b-4e57-aba0-993295c68a20";

async function main() {
  console.log("Starting stale lease protection test...");

  const endpoint = await prisma.endpoint.findUnique({
    where: { id: TEST_ENDPOINT_ID },
  });

  if (!endpoint) {
    throw new Error("Isolated local test endpoint not found");
  }

  const currentLeaseToken = "current-owner-token";
  const staleLeaseToken = "stale-worker-token";

  const job = await prisma.webhookJob.create({
    data: {
      endpointId: endpoint.id,
      event: "worker.stale-lease.test",
      payload: { message: "Stale lease protection test" },
      status: "PROCESSING",
      lockedAt: new Date(),
      leaseToken: currentLeaseToken,
    },
  });

  console.log("Created test job:", job.id);

  // Deliberately attempt delivery using the wrong lease token.
  const result = await deliverJob(job.id, staleLeaseToken);

  console.log("Delivery result:", result);

  const savedJob = await prisma.webhookJob.findUnique({
    where: { id: job.id },
  });

  const attempts = await prisma.deliveryAttempt.count({
    where: {
      endpointId: endpoint.id,
      event: "worker.stale-lease.test",
    },
  });

  console.log("\nDatabase verification:");
  console.log({
    status: savedJob?.status,
    attemptCount: savedJob?.attemptCount,
    leaseTokenPreserved: savedJob?.leaseToken === currentLeaseToken,
    deliveryAttempts: attempts,
  });

  if (result.status !== "STALE_LEASE") {
    throw new Error("Expected stale lease to be rejected");
  }

  if (!savedJob || savedJob.status !== "PROCESSING") {
    throw new Error("Job status was unexpectedly changed");
  }

  if (savedJob.leaseToken !== currentLeaseToken) {
    throw new Error("Current owner's lease token was changed");
  }

  if (savedJob.attemptCount !== 0 || attempts !== 0) {
    throw new Error("Stale worker unexpectedly recorded a delivery");
  }

  console.log("\nPASS: Stale lease protection verified.");
}

main()
  .catch((error) => {
    console.error("\nFAIL: Stale lease test failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
