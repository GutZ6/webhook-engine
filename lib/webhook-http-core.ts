
import https from "node:https";
import type { LookupFunction } from "node:net";
import type { ValidatedWebhookTarget } from "./url-safety";

const MAX_RESPONSE_BYTES = 10_000;
const REQUEST_TIMEOUT_MS = 10_000;

export interface WebhookTransportInput {
  url: string;
  payload: string;
  signature: string;
  timestamp: string;
  idempotencyKey: string;
  signal?: AbortSignal;
}

export async function sendWebhookToTarget(
  input: WebhookTransportInput,
  target: ValidatedWebhookTarget,
  testCa?: Buffer
): Promise<{
  statusCode: number;
  responseBody: string;
}> {
  if (input.signal?.aborted) {
    throw new Error("Webhook request was aborted");
  }

  return new Promise((resolve, reject) => {
    let settled = false;

    const finish = (
      error?: Error,
      result?: { statusCode: number; responseBody: string }
    ) => {
      if (settled) return;
      settled = true;

      input.signal?.removeEventListener("abort", onAbort);

      if (error) {
        reject(error);
      } else if (result) {
        resolve(result);
      } else {
        reject(new Error("Webhook request failed"));
      }
    };

    const onAbort = () => {
      request.destroy(new Error("Webhook request aborted"));
    };

    const pinnedLookup: LookupFunction = (
      _hostname,
      options,
      callback
    ) => {
      if (options.all) {
        callback(null, [{
          address: target.address,
          family: target.family,
        }]);
      } else {
        callback(null, target.address, target.family);
      }
    };

    const request = https.request(
      {
        protocol: "https:",
        hostname: target.hostname,
        port: Number(target.url.port || 443),
        path: target.url.pathname + target.url.search,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(input.payload),
          "x-signature": `sha256=${input.signature}`,
          "x-timestamp": input.timestamp,
          "x-idempotency-key": input.idempotencyKey,
        },
        lookup: pinnedLookup,
        servername: target.hostname,
        rejectUnauthorized: true,
        ...(testCa ? { ca: testCa } : {}),
        timeout: REQUEST_TIMEOUT_MS,
      },
      (response) => {
        const chunks: Buffer[] = [];
        let totalBytes = 0;

        response.on("data", (chunk: Buffer) => {
          totalBytes += chunk.length;

          if (totalBytes > MAX_RESPONSE_BYTES) {
            request.destroy(
              new Error("Webhook response exceeded size limit")
            );
            return;
          }

          chunks.push(chunk);
        });

        response.on("end", () => {
          finish(undefined, {
            statusCode: response.statusCode ?? 0,
            responseBody: Buffer.concat(chunks).toString("utf8"),
          });
        });

        response.on("aborted", () => {
          finish(new Error("Webhook response was interrupted"));
        });

        response.on("error", (error) => finish(error));
      }
    );

    input.signal?.addEventListener("abort", onAbort, { once: true });

    request.on("timeout", () => {
      request.destroy(new Error("Webhook request timed out"));
    });

    request.on("error", (error) => finish(error));

    request.end(input.payload);
  });
}
