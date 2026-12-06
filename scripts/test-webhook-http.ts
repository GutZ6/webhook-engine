
import { sendWebhook } from "../lib/webhook-http";

const tests = [
  { name: "Reject HTTP destinations", url: "http://example.com" },
  { name: "Reject localhost", url: "https://localhost" },
  { name: "Reject private IPv4", url: "https://192.168.1.1" },
  { name: "Reject loopback IPv6", url: "https://[::1]" },
  { name: "Reject cloud metadata IP", url: "https://169.254.169.254" },
  { name: "Reject private 10.x address", url: "https://10.0.0.1" },
  { name: "Reject private 172.16 address", url: "https://172.16.0.1" },
  { name: "Reject IPv4-mapped IPv6", url: "https://[::ffff:127.0.0.1]" },
  { name: "Reject internal hostname", url: "https://database.internal" },
  { name: "Reject local hostname", url: "https://printer.local" },
  { name: "Reject URL credentials", url: "https://user:pass@example.com" },
  { name: "Reject non-standard port", url: "https://example.com:8443" },
  { name: "Reject URL fragment", url: "https://example.com/#test" },
];

async function runTests() {
  let passed = 0;

  for (const test of tests) {
    try {
      await sendWebhook({
        url: test.url,
        payload: JSON.stringify({ test: true }),
        signature: "test-signature",
        timestamp: "1234567890",
        idempotencyKey: "security-test",
      });

      console.error(`FAIL: ${test.name} — request was not rejected`);
    } catch  {
      console.log(`PASS: ${test.name}`);
      passed++;
    }
  }

  console.log(`\n${passed}/${tests.length} tests passed`);

  if (passed !== tests.length) {
    process.exitCode = 1;
  }
}

runTests().catch((error) => {
  console.error("Test execution failed:", error);
  process.exitCode = 1;
});
