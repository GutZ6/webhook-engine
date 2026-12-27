
import { randomUUID } from "node:crypto";
import { prisma } from "../lib/prisma";
import { deliverJob } from "../lib/worker";
import { sendWebhook } from "../lib/webhook-http";

const MAX_ATTEMPTS = 5;
const BASE_DELAY_MS = 5_000;

async function main() {
  console.log("Starting database-backed retry test...");

  const endpoint = await prisma.endpoint.create({
    data: {
      url: "https://retry-test.invalid/webhook",
      secret: "local-test-secret",
      description: "RETRY TEST ONLY - NO NETWORK DELIVERY",
    },
  });

  const job = await prisma.webhookJob.create({
    data: {
      endpointId: endpoint.id,
      event: "worker.retry.test",
      payload: { message: "Testing retry scheduling" },
      status: "PENDING",
    },
  });

  console.log("Created isolated retry job:", job.id);

  const failingSender: typeof sendWebhook = async () => ({
    statusCode: 503,
    responseBody: "Simulated service unavailable",
  });

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const leaseToken = randomUUID();

    const claimed = await prisma.webhookJob.updateMany({
      where: {
        id: job.id,
        status: "PENDING",
        OR: [
          { nextRetryAt: null },
          { nextRetryAt: { lte: new Date() } },
        ],
      },
      data: {
        status: "PROCESSING",
        lockedAt: new Date(),
        leaseToken,
      },
    });

    if (claimed.count !== 1) {
      throw new Error(`Could not claim retry job for attempt ${attempt}`);
    }

    const startedAt = Date.now();

    const result = await deliverJob(
      job.id,
      leaseToken,
      failingSender
    );

    const completedAt = Date.now();

    const savedJob = await prisma.webhookJob.findUnique({
      where: { id: job.id },
    });

    if (!savedJob) {
      throw new Error("Retry job disappeared from database");
    }

    console.log(`\nAttempt ${attempt}:`, {
      result: result.status,
      persistedStatus: savedJob.status,
      attemptCount: savedJob.attemptCount,
      nextRetryAt: savedJob.nextRetryAt?.toISOString() ?? null,
    });

    if (savedJob.attemptCount !== attempt) {
      throw new Error(`Expected attemptCount ${attempt}`);
    }

    if (attempt < MAX_ATTEMPTS) {
      if (savedJob.status !== "PENDING" || !savedJob.nextRetryAt) {
        throw new Error("Expected a scheduled retry");
      }

      const elapsedMs = completedAt - startedAt;
      const scheduledFromStart =
        savedJob.nextRetryAt.getTime() - startedAt;

      const expectedBase = BASE_DELAY_MS * 2 ** (attempt - 1);

      // Retry delay is BASE_DELAY_MS * 2^(attempt-1),
      // plus random jitter between 0% and 20%.
      // Account for execution time between starting delivery
      // and calculating nextRetryAt.
      const minimum = expectedBase - 50;
      const maximum = elapsedMs + expectedBase * 1.2 + 100;

      if (
        scheduledFromStart < minimum ||
        scheduledFromStart > maximum
      ) {
        throw new Error(
          `Unexpected retry scheduling: ${scheduledFromStart}ms; ` +
          `expected ${minimum}-${maximum}ms`
        );
      }

      console.log(
        `PASS: Retry ${attempt} scheduled within backoff bounds.`
      );

      await prisma.webhookJob.update({
        where: { id: job.id },
        data: { nextRetryAt: new Date(0) },
      });
    } else {
      if (savedJob.status !== "FAILED") {
        throw new Error("Expected job to become FAILED after maximum attempts");
      }

      if (savedJob.nextRetryAt !== null) {
        throw new Error("Terminal failure should not have a retry time");
      }

      console.log("PASS: Maximum attempts reached; job permanently FAILED.");
    }
  }

  const attempts = await prisma.deliveryAttempt.findMany({
    where: {
      endpointId: endpoint.id,
      event: "worker.retry.test",
    },
    orderBy: { createdAt: "asc" },
  });

  if (attempts.length !== MAX_ATTEMPTS) {
    throw new Error(`Expected ${MAX_ATTEMPTS} delivery records`);
  }

  if (attempts.some((attempt) => attempt.statusCode !== 503)) {
    throw new Error("Expected every attempt to record HTTP 503");
  }

  if (attempts.some((attempt) => attempt.status !== "failed")) {
    throw new Error("Expected every failed attempt to be recorded");
  }

  console.log("\nPASS: All five delivery attempts persisted.");
  console.log("PASS: Exponential backoff and retry exhaustion verified.");
  console.log("Retry integration test completed successfully.");
}

main()
  .catch((error) => {
    console.error("\nFAIL: Retry integration test:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
