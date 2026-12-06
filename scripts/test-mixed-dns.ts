
import { validateWebhookUrl } from "../lib/url-safety";

async function main() {
  let passed = 0;

  console.log("TEST 1: Public + private IPv4");

  try {
    await validateWebhookUrl("https://mixed.test", async () => [
      { address: "8.8.8.8", family: 4 },
      { address: "192.168.1.10", family: 4 },
    ]);

    throw new Error("Mixed DNS response should have been rejected");
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Mixed DNS response should have been rejected"
    ) {
      throw error;
    }

    console.log("PASS: Mixed public/private DNS rejected.");
    passed++;
  }

  console.log("\nTEST 2: Private + public IPv4 (reversed)");

  try {
    await validateWebhookUrl("https://mixed-reverse.test", async () => [
      { address: "10.0.0.1", family: 4 },
      { address: "1.1.1.1", family: 4 },
    ]);

    throw new Error("Reversed mixed DNS response should have been rejected");
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Reversed mixed DNS response should have been rejected"
    ) {
      throw error;
    }

    console.log("PASS: Reversed mixed DNS response rejected.");
    passed++;
  }

  console.log("\nTEST 3: All-public DNS response");

  const target = await validateWebhookUrl(
    "https://public-only.test",
    async () => [
      { address: "8.8.8.8", family: 4 },
      { address: "1.1.1.1", family: 4 },
    ]
  );

  if (target.address !== "8.8.8.8") {
    throw new Error("Expected first validated public address to be selected");
  }

  console.log("PASS: All-public DNS response accepted.");
  passed++;

  console.log("\nTEST 4: Empty DNS response");

  try {
    await validateWebhookUrl("https://empty.test", async () => []);

    throw new Error("Empty DNS response should have been rejected");
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "Empty DNS response should have been rejected"
    ) {
      throw error;
    }

    console.log("PASS: Empty DNS response rejected.");
    passed++;
  }

  console.log("\nTEST 5: DNS resolution failure");

  try {
    await validateWebhookUrl("https://failure.test", async () => {
      throw new Error("Simulated DNS failure");
    });

    throw new Error("DNS failure should have been rejected");
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === "DNS failure should have been rejected"
    ) {
      throw error;
    }

    console.log("PASS: DNS resolution failure rejected.");
    passed++;
  }

  console.log(`\n${passed}/5 mixed-DNS tests passed.`);
}

main().catch((error) => {
  console.error("\nFAIL: Mixed-DNS test:", error);
  process.exitCode = 1;
});
