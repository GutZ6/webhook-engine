import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { enqueueWebhook } from "@/lib/queue";

export async function POST(req: Request) {
  let event: unknown;
  let data: unknown;

  try {
    const body = await req.json();
    event = body?.event;
    data = body?.data;
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  if (
    typeof event !== "string" ||
    !event.trim() ||
    data === undefined
  ) {
    return NextResponse.json(
      { error: "Both event and data are required" },
      { status: 400 }
    );
  }

  try {
    const endpoints = await prisma.endpoint.findMany({
      select: { id: true },
    });

    const results = await Promise.all(
      endpoints.map(async (endpoint: { id: string }) => {
        const job = await enqueueWebhook({
          endpointId: endpoint.id,
          event,
          payload: data,
        });

        return {
          endpointId: endpoint.id,
          jobId: job.id,
          status: job.status,
        };
      })
    );

    return NextResponse.json(
      { queued: results.length, results },
      { status: 202 }
    );
  } catch (cause) {
    console.error("Webhook enqueue failed:", cause);

    return NextResponse.json(
      { error: "Failed to enqueue webhooks" },
      { status: 500 }
    );
  }
}