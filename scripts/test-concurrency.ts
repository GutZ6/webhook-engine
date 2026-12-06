
import { prisma } from "../lib/prisma";
import { claimNextJob } from "../lib/worker";

async function main() {
  console.log("Starting concurrent claim test...");

  const endpoint = await prisma.endpoint.create({
    data: {
      url: "https://concurrency-test.invalid/webhook",
      secret: "local-test-secret",
      description: "CONCURRENCY TEST ONLY - NO NETWORK DELIVERY",
    },
  });

  const jobs = await prisma.webhookJob.createMany({
    data: [
      {
        endpointId: endpoint.id,
        event: "worker.concurrent.test.1",
        payload: { test: 1 },
        status: "PENDING",
      },
      {
        endpointId: endpoint.id,
        event: "worker.concurrent.test.2",
        payload: { test: 2 },
        status: "PENDING",
      },
    ],
  });

  if (jobs.count !== 2) {
    throw new Error("Could not create both test jobs");
  }

  console.log("Created two isolated pending jobs.");

  const [workerA, workerB] = await Promise.all([
    claimNextJob(endpoint.id),
    claimNextJob(endpoint.id),
  ]);

  console.log("Worker A claimed:", workerA?.id ?? null);
  console.log("Worker B claimed:", workerB?.id ?? null);

  if (!workerA || !workerB) {
    throw new Error("Both workers should have claimed a job");
  }

  if (workerA.id === workerB.id) {
    throw new Error("Both workers claimed the same job!");
  }

  if (workerA.status !== "PROCESSING" || workerB.status !== "PROCESSING") {
    throw new Error("Claimed jobs should both be PROCESSING");
  }

  if (!workerA.leaseToken || !workerB.leaseToken) {
    throw new Error("Each claimed job should have a lease token");
  }

  if (workerA.leaseToken === workerB.leaseToken) {
    throw new Error("Workers should have different lease tokens");
  }

  const savedJobs = await prisma.webhookJob.findMany({
    where: {
      endpointId: endpoint.id,
    },
  });

  if (savedJobs.length !== 2) {
    throw new Error("Expected exactly two test jobs");
  }

  if (savedJobs.some((job) => job.status !== "PROCESSING")) {
    throw new Error("Both jobs should remain PROCESSING");
  }

  console.log("\nPASS: Both workers claimed a job.");
  console.log("PASS: Workers claimed different jobs.");
  console.log("PASS: Each job has a distinct lease token.");
  console.log("PASS: Both jobs persisted as PROCESSING.");
  console.log("Concurrency integration test completed successfully.");
}

main()
  .catch((error) => {
    console.error("\nFAIL: Concurrency test:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });