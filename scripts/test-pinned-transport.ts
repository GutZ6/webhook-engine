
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
    event: "transport.pinning.test",
    data: { test: true },
  });

  const timestamp = Math.floor(Date.now() / 1000).toString();
  const idempotencyKey = `pinned-transport-${Date.now()}`;
  const secret = "local-test-secret";

  const signature = createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`)
    .digest("hex");

  const ca = readFileSync("scripts/certs/localhost-ca.pem");

  console.log("Testing pinned-IP HTTPS transport...");
  console.log("Hostname:", target.hostname);
  console.log("Pinned address:", target.address);

  const result = await sendWebhookToTarget(
    {
      url: url.toString(),
      payload,
      signature,
      timestamp,
      idempotencyKey,
    },
    target,
    ca
  );

  console.log("HTTP status:", result.statusCode);
  console.log("Response:", result.responseBody);

  if (result.statusCode !== 200) {
    throw new Error("Expected HTTP 200 from test receiver");
  }

  console.log("\nPASS: Pinned-IP HTTPS request succeeded.");
  console.log("PASS: TLS certificate verification succeeded.");
  console.log("PASS: Receiver accepted the valid HMAC signature.");
}

main().catch((error) => {
  console.error("\nFAIL: Pinned transport test:", error);
  process.exitCode = 1;
});
