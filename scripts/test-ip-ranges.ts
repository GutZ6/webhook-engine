
import { validateWebhookUrl } from "../lib/url-safety";

const blockedAddresses = [
  "100.64.0.1",       // Carrier-grade NAT
  "192.0.2.1",        // Documentation
  "198.51.100.1",     // Documentation
  "203.0.113.1",      // Documentation
  "240.0.0.1",        // Reserved IPv4
  "255.255.255.255",  // Broadcast
  "0.0.0.0",          // Unspecified IPv4
  "224.0.0.1",        // Multicast
  "169.254.1.1",      // Link-local
  "::",               // Unspecified IPv6
  "ff02::1",          // IPv6 multicast
  "2001:db8::1",      // IPv6 documentation
  "fc00::1",          // IPv6 unique-local
  "fe80::1",          // IPv6 link-local
];

async function main() {
  let passed = 0;

  for (const address of blockedAddresses) {
    const isIPv6 = address.includes(":");
    const url = isIPv6
      ? `https://[${address}]`
      : `https://${address}`;

    try {
      await validateWebhookUrl(url);
      console.error(`FAIL: ${address} should have been blocked`);
    } catch {
      console.log(`PASS: ${address} blocked`);
      passed++;
    }
  }

  console.log(`\n${passed}/${blockedAddresses.length} IP-range tests passed`);

  if (passed !== blockedAddresses.length) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error("IP-range test failed:", error);
  process.exitCode = 1;
});
