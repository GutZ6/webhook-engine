
import { createHmac, randomUUID } from "node:crypto";
import { prisma } from "./prisma";
import type { Prisma } from "@prisma/client";
import { sendWebhook } from "./webhook-http";

const MAX_ATTEMPTS = 5;
const BASE_RETRY_DELAY_MS = 5_000;
const MAX_RETRY_DELAY_MS = 5 * 60_000;
const LEASE_DURATION_MS = 60_000;
const LEASE_RENEW_INTERVAL_MS = 15_000;

type WebhookSender = typeof sendWebhook;

function getRetryDelay(attempt: number): number {
  const exponential = Math.min(
    BASE_RETRY_DELAY_MS * 2 ** (attempt - 1),
    MAX_RETRY_DELAY_MS
  );
  return Math.round(exponential + Math.random() * exponential * 0.2);
}

export async function recoverExpiredJobs() {
  const expiredBefore = new Date(Date.now() - LEASE_DURATION_MS);

  return prisma.webhookJob.updateMany({
    where: {
      status: "PROCESSING",
      lockedAt: { lt: expiredBefore },
    },
    data: {
      status: "PENDING",
      lockedAt: null,
      leaseToken: null,
      nextRetryAt: new Date(),
    },
  });
}

export async function claimNextJob(endpointId?: string) {
  return prisma.$transaction(async (tx: Prisma.TransactionClient) => {
    const expiredBefore = new Date(Date.now() - LEASE_DURATION_MS);

    await tx.webhookJob.updateMany({
      where: {
        status: "PROCESSING",
        lockedAt: { lt: expiredBefore },
      },
      data: {
        status: "PENDING",
        lockedAt: null,
        leaseToken: null,
        nextRetryAt: new Date(),
      },
    });

    const jobs = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM "WebhookJob"
      WHERE status = 'PENDING'
        AND ("nextRetryAt" IS NULL OR "nextRetryAt" <= NOW())
        AND (
          ${endpointId ?? null}::text IS NULL
          OR "endpointId" = ${endpointId ?? null}
        )
      ORDER BY "createdAt" ASC
      LIMIT 1
      FOR UPDATE SKIP LOCKED
    `;

    if (jobs.length === 0) return null;

    return tx.webhookJob.update({
      where: { id: jobs[0].id },
      data: {
        status: "PROCESSING",
        lockedAt: new Date(),
        leaseToken: randomUUID(),
      },
    });
  });
}

export async function deliverJob(
  jobId: string,
  leaseToken: string,
  sender: WebhookSender = sendWebhook
) {
  const job = await prisma.webhookJob.findFirst({
    where: { id: jobId, status: "PROCESSING", leaseToken },
    include: { endpoint: true },
  });

  if (!job) return { status: "STALE_LEASE" as const };

  const attemptNumber = job.attemptCount + 1;
  const payload = JSON.stringify({
    event: job.event,
    data: job.payload,
  });
  const timestamp = Math.floor(Date.now() / 1000).toString();

  const signature = createHmac("sha256", job.endpoint.secret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");

  const controller = new AbortController();
  let leaseLost = false;
  let renewalInProgress = false;

  const renewalTimer = setInterval(async () => {
    if (renewalInProgress || leaseLost) return;
    renewalInProgress = true;

    try {
      const renewed = await prisma.webhookJob.updateMany({
        where: { id: jobId, status: "PROCESSING", leaseToken },
        data: { lockedAt: new Date() },
      });

      if (renewed.count !== 1) {
        leaseLost = true;
        controller.abort();
      }
    } catch (error) {
      console.error("Lease renewal failed:", error);
      leaseLost = true;
      controller.abort();
    } finally {
      renewalInProgress = false;
    }
  }, LEASE_RENEW_INTERVAL_MS);

  let statusCode: number | null = null;
  let responseBody = "";
  let deliveryError: unknown = null;

  try {
    const response = await sender({
      url: job.endpoint.url,
      payload,
      signature,
      timestamp,
      idempotencyKey: job.id,
      signal: controller.signal,
    });

    statusCode = response.statusCode;
    responseBody = response.responseBody;
  } catch (error) {
    deliveryError = error;
    responseBody = error instanceof Error
      ? error.message
      : "Unknown delivery error";
  } finally {
    clearInterval(renewalTimer);
  }

  if (leaseLost) return { status: "STALE_LEASE" as const };

  const successful =
    statusCode !== null && statusCode >= 200 && statusCode < 300;
  const permanentlyFailed = !successful && attemptNumber >= MAX_ATTEMPTS;

  const nextStatus = successful
    ? "SUCCESS"
    : permanentlyFailed
      ? "FAILED"
      : "PENDING";

  const nextRetryAt = nextStatus === "PENDING"
    ? new Date(Date.now() + getRetryDelay(attemptNumber))
    : null;

  const persisted = await prisma.$transaction(
    async (tx: Prisma.TransactionClient) => {
      const updated = await tx.webhookJob.updateMany({
        where: { id: jobId, status: "PROCESSING", leaseToken },
        data: {
          status: nextStatus,
          attemptCount: attemptNumber,
          nextRetryAt,
          lockedAt: null,
          leaseToken: null,
        },
      });

      if (updated.count !== 1) return false;

      await tx.deliveryAttempt.create({
        data: {
          endpointId: job.endpointId,
          event: job.event,
          payload: job.payload as Prisma.InputJsonValue,
          status: successful ? "success" : "failed",
          statusCode,
          responseBody: responseBody.slice(0, 10_000),
          attemptCount: attemptNumber,
          nextRetryAt,
        },
      });

      return true;
    }
  );

  if (!persisted) return { status: "STALE_LEASE" as const };

  if (successful) {
    return {
      status: "SUCCESS" as const,
      statusCode,
      attemptCount: attemptNumber,
    };
  }

  if (permanentlyFailed) {
    return {
      status: "FAILED" as const,
      statusCode,
      attemptCount: attemptNumber,
      error: deliveryError instanceof Error
        ? deliveryError.message
        : responseBody,
    };
  }

  return {
    status: "RETRY_SCHEDULED" as const,
    statusCode,
    attemptCount: attemptNumber,
    nextRetryAt,
  };
}
