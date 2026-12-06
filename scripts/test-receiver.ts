
import https from "node:https";
import { readFileSync } from "node:fs";
import { createHmac, timingSafeEqual } from "node:crypto";

const PORT = 8443;
const MAX_BODY_BYTES = 100_000;
const processedKeys = new Set<string>();

const password = process.env.WEBHOOK_TEST_CERT_PASSWORD;

if (!password) {
  throw new Error("Missing WEBHOOK_TEST_CERT_PASSWORD");
}

const server = https.createServer(
  {
    pfx: readFileSync("scripts/certs/localhost.pfx"),
    passphrase: password,
  },
  (req, res) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on("data", (chunk: Buffer) => {
      totalBytes += chunk.length;

      if (totalBytes > MAX_BODY_BYTES) {
        res.writeHead(413).end();
        req.destroy();
        return;
      }

      chunks.push(chunk);
    });

    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      const timestamp = req.headers["x-timestamp"];
      const suppliedSignature = req.headers["x-signature"];
      const idempotencyKey = req.headers["x-idempotency-key"];

      if (
        typeof timestamp !== "string" ||
        typeof suppliedSignature !== "string" ||
        typeof idempotencyKey !== "string"
      ) {
        res.writeHead(400).end("Missing webhook headers");
        return;
      }

      const expectedSignature =
        "sha256=" +
        createHmac("sha256", "local-test-secret")
          .update(`${timestamp}.${rawBody}`)
          .digest("hex");

      const supplied = Buffer.from(suppliedSignature);
      const expected = Buffer.from(expectedSignature);

      const validSignature =
        supplied.length === expected.length &&
        timingSafeEqual(supplied, expected);

      if (!validSignature) {
        res.writeHead(401).end("Invalid signature");
        return;
      }

      let parsedBody: unknown;

      try {
        parsedBody = JSON.parse(rawBody);
      } catch {
        res.writeHead(400).end("Invalid JSON");
        return;
      }

      if (processedKeys.has(idempotencyKey)) {
        res.writeHead(200, {
          "Content-Type": "application/json",
        });

        res.end(JSON.stringify({
          received: true,
          duplicate: true,
          idempotencyKey,
        }));

        return;
      }

      processedKeys.add(idempotencyKey);

      console.log("Received new valid webhook:");
      console.log("Event body:", parsedBody);
      console.log("Idempotency key:", idempotencyKey);

      res.writeHead(200, {
        "Content-Type": "application/json",
      });

      res.end(JSON.stringify({
        received: true,
        duplicate: false,
        idempotencyKey,
      }));
    });
  }
);

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Local HTTPS receiver listening on https://localhost:${PORT}`);
});
