
import { validateWebhookUrl } from "../lib/url-safety";

const testCases = [
  // Protocol and URL validation
  { url: "http://127.0.0.1", shouldPass: false },
  { url: "ftp://example.com", shouldPass: false },
  { url: "https://user:pass@example.com", shouldPass: false },
  { url: "https://example.com:8443", shouldPass: false },
  { url: "https://example.com/path#fragment", shouldPass: false },

  // Local and internal hostnames
  { url: "https://localhost", shouldPass: false },
  { url: "https://test.localhost", shouldPass: false },
  { url: "https://printer.local", shouldPass: false },
  { url: "https://database.internal", shouldPass: false },

  // Private and loopback IPv4
  { url: "https://127.0.0.1", shouldPass: false },
  { url: "https://10.0.0.1", shouldPass: false },
  { url: "https://172.16.0.1", shouldPass: false },
  { url: "https://192.168.1.1", shouldPass: false },
  { url: "https://169.254.169.254", shouldPass: false },

  // IPv6
  { url: "https://[::1]", shouldPass: false },
  { url: "https://[fc00::1]", shouldPass: false },
  { url: "https://[fe80::1]", shouldPass: false },
  { url: "https://[::ffff:127.0.0.1]", shouldPass: false },

  // Public destinations
  { url: "https://example.com", shouldPass: true },
];

async function runTests() {
  let failures = 0;

  for (const test of testCases) {
    try {
      await validateWebhookUrl(test.url);

      if (!test.shouldPass) {
        console.error(`FAIL: ${test.url} should have been blocked`);
        failures++;
      } else {
        console.log(`PASS: ${test.url} accepted`);
      }
    } catch (error) {
      if (test.shouldPass) {
        console.error(
          `FAIL: ${test.url} should have been accepted`,
          error instanceof Error ? error.message : error
        );
        failures++;
      } else {
        console.log(`PASS: ${test.url} blocked`);
      }
    }
  }

  console.log(
    `\n${testCases.length - failures}/${testCases.length} tests passed`
  );

  if (failures > 0) {
    process.exitCode = 1;
  }
}

runTests().catch((error) => {
  console.error("Test execution failed:", error);
  process.exitCode = 1;
});
