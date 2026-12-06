
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { sendWebhookToTarget } from "../lib/webhook-http-core";
import type { ValidatedWebhookTarget } from "../lib/url-safety";

async function main() {
  const url = new URL("https://localhost:8443/webhooks");

  const target: ValidatedWebhookTarget = {
    url,
    hostname: "localhost",
    address: "127.0.0.1",
    family: 4,
  };

  const payload = JSON.stringify({
    event: "user.created",
    data: {
      userId: "test-user-001",
      name: "Webhook Test",
    },
  });

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const idempotencyKey = "local-test-job-001";
  const secret = "local-test-secret";

  const signature = createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");

  const ca = readFileSync("scripts/certs/localhost-ca.pem");

  const request = {
    url: url.toString(),
    payload,
    signature,
    timestamp,
    idempotencyKey,
  };

  console.log("TEST 1: First delivery");

  const first = await sendWebhookToTarget(request, target, ca);
  console.log(first.statusCode, first.responseBody);

  const firstResult = JSON.parse(first.responseBody);

  if (first.statusCode !== 200 || firstResult.duplicate !== false) {
    throw new Error("First delivery should be accepted as new");
  }

  console.log("PASS: First delivery accepted.\n");

  console.log("TEST 2: Duplicate delivery");

  const second = await sendWebhookToTarget(request, target, ca);
  console.log(second.statusCode, second.responseBody);

  const secondResult = JSON.parse(second.responseBody);

  if (second.statusCode !== 200 || secondResult.duplicate !== true) {
    throw new Error("Repeated delivery should be recognised as duplicate");
  }

  console.log("PASS: Duplicate delivery recognised.\n");

  console.log("TEST 3: Tampered signature");

  const tamperedSignature =
    (signature[0] === "0" ? "1" : "0") + signature.slice(1);

  const invalid = await sendWebhookToTarget(
    {
      ...request,
      signature: tamperedSignature,
      idempotencyKey: "local-test-job-002",
    },
    target,
    ca
  );

  console.log(invalid.statusCode, invalid.responseBody);

  if (invalid.statusCode !== 401) {
    throw new Error("Tampered signature should be rejected");
  }

  console.log("PASS: Tampered signature rejected.");

  console.log("\n3/3 delivery tests passed.");
}

main().catch((error) => {
  console.error("\nDELIVERY TEST FAILED:", error);
  process.exitCode = 1;
});
