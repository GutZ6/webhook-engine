
import { NextRequest, NextResponse, connection } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  await connection();

  try {
    const { searchParams } = new URL(req.url);
    const endpointId = searchParams.get("endpointId");
    const status = searchParams.get("status");
    const limitParam = searchParams.get("limit");

    const parsedLimit = limitParam
      ? Number.parseInt(limitParam, 10)
      : 20;

    const take = Number.isNaN(parsedLimit)
      ? 20
      : Math.min(Math.max(parsedLimit, 1), 100);

    const where: Prisma.DeliveryAttemptWhereInput = {};

    if (endpointId) where.endpointId = endpointId;
    if (status) where.status = status;

    const [deliveries, activeJobCount] = await Promise.all([
      prisma.deliveryAttempt.findMany({
        where,
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          endpointId: true,
          event: true,
          payload: true,
          status: true,
          statusCode: true,
          responseBody: true,
          attemptCount: true,
          createdAt: true,
          endpoint: {
            select: {
              id: true,
              url: true,
              description: true,
            },
          },
        },
      }),
      prisma.webhookJob.count({
        where: {
          status: { in: ["PENDING", "RETRY_SCHEDULED"] },
        },
      }),
    ]);

    return NextResponse.json(
      {
        success: true,
        count: deliveries.length,
        activeJobCount,
        data: deliveries,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    console.error("Failed to fetch delivery logs:", error);

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error
          ? error.message
          : "Failed to fetch delivery logs",
      },
      { status: 500 }
    );
  }
}
