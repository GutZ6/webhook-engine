
import { prisma } from "./prisma";

interface EnqueueWebhookInput {
  endpointId: string;
  event: string;
  payload: unknown;
}

export async function enqueueWebhook({
  endpointId,
  event,
  payload,
}: EnqueueWebhookInput) {
  const job = await prisma.webhookJob.create({
    data: {
      endpointId,
      event,
      payload: payload as object,
      status: "PENDING",
    },
  });

  return job;
}
