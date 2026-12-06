
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { prisma } from "../lib/prisma";
import { deliverJob } from "../lib/worker";
import {
  sendWebhookToTarget,
  type WebhookTransportInput,
} from "../lib/webhook-http-core";
import type { ValidatedWebhookTarget } from "../lib/url-safety";

async function main() {
  console.log("Starting isolated worker lifecycle test...");

  // This target is used only by this test script.
  // Production URL validation remains unchanged.
  const target: ValidatedWebhookTarget = {
    url: new URL("https://localhost:8443/webhooks"),
    hostname: "localhost",
    address: "127.0.0.1",
    family: 4,
  };

  const testCa = readFileSync(
    join(process.cwd(), "scripts", "certs", "localhost-ca.pem")
  );

  // Create a dedicated endpoint. Its secret matches the local test receiver.
  const endpoint = await prisma.endpoint.create({
    data: {
      url: "https://localhost:8443/webhooks",
      secret: "local-test-secret",
      description: "LOCAL WORKER LIFECYCLE TEST ONLY",
    },
  });

  console.log("Created isolated test endpoint:", endpoint.id);

  const job = await prisma.webhookJob.create({
    data: {
      endpointId: endpoint.id,
      event: "worker.lifecycle.test",
      payload: {
        testId: randomUUID(),
        message: "Database-backed worker lifecycle test",
      },
      status: "PENDING",
    },
  });

  console.log("Created test job:", job.id);

  // Claim this exact job. Do not call claimNextJob(), which could
  // consume one of the three existing pending jobs.
  const leaseToken = randomUUID();

  const claimed = await prisma.webhookJob.updateMany({
    where: {
      id: job.id,
      status: "PENDING",
      leaseToken: null,
    },
    data: {
      status: "PROCESSING",
      lockedAt: new Date(),
      leaseToken,
    },
  });

  if (claimed.count !== 1) {
    throw new Error("Could not claim the isolated test job");
  }

  console.log("PASS: Test job claimed with a lease.");

  // Explicitly inject the local test transport.
  const testSender = (input: WebhookTransportInput) =>
    sendWebhookToTarget(input, target, testCa);

  const result = await deliverJob(job.id, leaseToken, testSender);

  console.log("Delivery result:", result);

  const savedJob = await prisma.webhookJob.findUnique({
    where: { id: job.id },
  });

  const attempts = await prisma.deliveryAttempt.findMany({
    where: {
      endpointId: endpoint.id,
      event: "worker.lifecycle.test",
    },
    orderBy: { createdAt: "desc" },
  });

  console.log("\nDatabase verification:");
  console.log({
    jobId: savedJob?.id,
    status: savedJob?.status,
    attemptCount: savedJob?.attemptCount,
    lockedAt: savedJob?.lockedAt,
    leaseToken: savedJob?.leaseToken,
    deliveryAttempts: attempts.length,
    attemptStatus: attempts[0]?.status,
    responseCode: attempts[0]?.statusCode,
  });

  if (result.status !== "SUCCESS") {
    throw new Error(`Expected SUCCESS, received ${result.status}`);
  }

  if (!savedJob || savedJob.status !== "SUCCESS") {
    throw new Error("Job was not persisted as SUCCESS");
  }

  if (savedJob.attemptCount !== 1) {
    throw new Error("Expected exactly one recorded attempt");
  }

  if (savedJob.lockedAt !== null || savedJob.leaseToken !== null) {
    throw new Error("Job lease was not cleared after completion");
  }

  if (attempts.length !== 1 || attempts[0].statusCode !== 200) {
    throw new Error("Expected one successful HTTP 200 delivery attempt");
  }

  console.log("\nPASS: Database-backed worker lifecycle test passed.");
  console.log("The test endpoint and successful records are retained for inspection.");
}

main()
  .catch((error) => {
    console.error("\nFAIL: Worker lifecycle test failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
