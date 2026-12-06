
import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { validateWebhookUrl } from "@/lib/url-safety";

export async function GET() {
  try {
    const endpoints = await prisma.endpoint.findMany({
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        url: true,
        description: true,
        createdAt: true,
      },
    });

    return NextResponse.json({
      success: true,
      data: endpoints,
    });
  } catch (error) {
    console.error("Failed to fetch endpoints:", error);

    return NextResponse.json(
      { success: false, error: "Failed to fetch endpoints" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  let body: unknown;

  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { success: false, error: "Invalid JSON body" },
      { status: 400 }
    );
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json(
      { success: false, error: "Invalid request body" },
      { status: 400 }
    );
  }

  const input = body as Record<string, unknown>;
  const { url, description } = input;

  if (typeof url !== "string" || !url.trim()) {
    return NextResponse.json(
      { success: false, error: "A valid URL is required" },
      { status: 400 }
    );
  }

  if (
    description !== undefined &&
    description !== null &&
    typeof description !== "string"
  ) {
    return NextResponse.json(
      { success: false, error: "Description must be a string" },
      { status: 400 }
    );
  }

  try {
    await validateWebhookUrl(url.trim());
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : "Webhook URL validation failed";

    return NextResponse.json(
      { success: false, error: message },
      { status: 400 }
    );
  }

  const endpointSecret = randomBytes(32).toString("hex");

  try {
    const endpoint = await prisma.endpoint.create({
      data: {
        url: url.trim(),
        secret: endpointSecret,
        description:
          typeof description === "string" && description.trim()
            ? description.trim()
            : null,
      },
      select: {
        id: true,
        url: true,
        description: true,
        createdAt: true,
      },
    });

    return NextResponse.json(
      {
        success: true,
        message: "Endpoint created successfully. Save its secret securely; it will not be shown again.",
        data: {
          ...endpoint,
          secret: endpointSecret,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Error creating endpoint:", error);

    return NextResponse.json(
      { success: false, error: "Failed to create endpoint" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");

  if (!id) {
    return NextResponse.json(
      { success: false, error: "Endpoint id is required" },
      { status: 400 }
    );
  }

  try {
    await prisma.endpoint.delete({ where: { id } });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("Error deleting endpoint:", error);

    return NextResponse.json(
      { success: false, error: "Failed to delete endpoint" },
      { status: 500 }
    );
  }
}
