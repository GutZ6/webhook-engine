
import { validateWebhookUrl } from "./url-safety";
import {
  sendWebhookToTarget,
  type WebhookTransportInput,
} from "./webhook-http-core";

export async function sendWebhook(input: WebhookTransportInput): Promise<{
  statusCode: number;
  responseBody: string;
}> {
  const target = await validateWebhookUrl(input.url);

  return sendWebhookToTarget(input, target);
}
