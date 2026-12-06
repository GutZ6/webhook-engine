
import { claimNextJob, deliverJob } from "../lib/worker";
import { prisma } from "../lib/prisma";

const POLL_INTERVAL_MS = 1_000;

let shuttingDown = false;

function requestShutdown(signal: string) {
  if (shuttingDown) return;

  console.log(`\n${signal} received. Graceful shutdown requested.`);
  shuttingDown = true;
}

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

async function releaseClaimedJob(jobId: string, leaseToken: string) {
  const released = await prisma.webhookJob.updateMany({
    where: {
      id: jobId,
      status: "PROCESSING",
      leaseToken,
    },
    data: {
      status: "PENDING",
      lockedAt: null,
      leaseToken: null,
      nextRetryAt: new Date(),
    },
  });

  if (released.count === 1) {
    console.log(`Released unprocessed job: ${jobId}`);
  }
}

async function runWorker() {
  console.log("Webhook worker started");

  process.on("SIGINT", () => requestShutdown("SIGINT"));
  process.on("SIGTERM", () => requestShutdown("SIGTERM"));

  process.on("message", (message) => {
    if (message === "shutdown") {
      requestShutdown("IPC shutdown");
    }
  });

  try {
    while (!shuttingDown) {
      try {
        const endpointId = process.env.WEBHOOK_WORKER_ENDPOINT_ID;
        const job = await claimNextJob(endpointId);

        if (!job) {
          await sleep(POLL_INTERVAL_MS);
          continue;
        }

        if (!job.leaseToken) {
          console.error(`Job ${job.id} has no lease token`);
          continue;
        }

        if (shuttingDown) {
          await releaseClaimedJob(job.id, job.leaseToken);
          break;
        }

        console.log(`Processing job: ${job.id}`);

        const result = await deliverJob(job.id, job.leaseToken);
        console.log("Delivery result:", result);
      } catch (error) {
        console.error("Worker error:", error);

        if (!shuttingDown) {
          await sleep(POLL_INTERVAL_MS);
        }
      }
    }
  } finally {
    console.log("Webhook worker shutting down...");

    await prisma.$disconnect();

    // Close the child-side IPC channel so the process can exit.
    if (process.connected) {
      process.disconnect();
    }

    console.log("Webhook worker stopped.");
  }
}

runWorker().catch(async (error: unknown) => {
  console.error("Worker stopped unexpectedly:", error);
  process.exitCode = 1;

  await prisma.$disconnect();

  if (process.connected) {
    process.disconnect();
  }
});
