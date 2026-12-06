
import { PrismaClient } from "@prisma/client";
import { spawn, type ChildProcess } from "node:child_process";
import { resolve } from "node:path";

const prisma = new PrismaClient();

function waitForOutput(
  child: ChildProcess,
  getOutput: () => string,
  expected: string,
  timeoutMs = 15000
): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const check = () => {
      if (getOutput().includes(expected)) {
        clearTimeout(timer);
        resolvePromise();
      }
    };

    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for: ${expected}`));
    }, timeoutMs);

    child.stdout?.on("data", check);
    child.stderr?.on("data", check);
    check();
  });
}

async function main() {
  let child: ChildProcess | undefined;
  let endpointId: string | undefined;
  let output = "";

  try {
    console.log("Starting graceful shutdown test...");

    const endpoint = await prisma.endpoint.create({
      data: {
        url: "https://shutdown-test.invalid/webhook",
        secret: "local-test-secret",
        description: "Isolated graceful shutdown test",
      },
    });

    endpointId = endpoint.id;
    console.log(`Created isolated test endpoint: ${endpoint.id}`);

    child = spawn(
      process.execPath,
      [
        resolve("node_modules/tsx/dist/cli.mjs"),
        resolve("scripts/worker.ts"),
      ],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          WEBHOOK_WORKER_ENDPOINT_ID: endpoint.id,
        },
        stdio: ["ignore", "pipe", "pipe", "ipc"],
      }
    );

    child.stdout?.on("data", (data: Buffer) => {
      const text = data.toString();
      output += text;
      process.stdout.write(text);
    });

    child.stderr?.on("data", (data: Buffer) => {
      const text = data.toString();
      output += text;
      process.stderr.write(text);
    });

    await waitForOutput(child, () => output, "Webhook worker started");

    console.log("\nSending IPC shutdown request...");

    // Register the exit listener before requesting shutdown.
    const exitPromise = new Promise<number | null>((resolvePromise, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Worker shutdown timed out"));
      }, 15000);

      child!.once("exit", (code) => {
        clearTimeout(timeout);
        resolvePromise(code);
      });

      child!.once("error", (error) => {
        clearTimeout(timeout);
        reject(error);
      });
    });

    await new Promise<void>((resolvePromise, reject) => {
      child!.send("shutdown", (error) => {
        if (error) {
          reject(error);
          return;
        }

        if (child!.connected) {
          child!.disconnect();
        }

        resolvePromise();
      });
    });

    const exitCode = await exitPromise;

    if (exitCode !== 0) {
      throw new Error(`Worker exited with unexpected code: ${exitCode}`);
    }

    if (!output.includes("Webhook worker stopped.")) {
      throw new Error("Worker exited without confirming graceful shutdown");
    }

    console.log("\nPASS: Worker shut down gracefully.");
  } finally {
    if (
      child &&
      child.exitCode === null &&
      child.signalCode === null
    ) {
      child.kill();
    }

    if (endpointId) {
      await prisma.endpoint.deleteMany({
        where: { id: endpointId },
      });

      console.log("Isolated test endpoint cleaned up.");
    }

    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error("\nFAIL: Shutdown test:", error);
  process.exitCode = 1;
});
