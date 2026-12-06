
import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";

export interface ValidatedWebhookTarget {
  url: URL;
  hostname: string;
  address: string;
  family: 4 | 6;
}

type ResolvedAddress = {
  address: string;
  family: number;
};

type DnsResolver = (
  hostname: string
) => Promise<ResolvedAddress[]>;

async function defaultResolver(
  hostname: string
): Promise<ResolvedAddress[]> {
  return lookup(hostname, {
    all: true,
    verbatim: true,
  });
}

function isPublicAddress(address: string): boolean {
  try {
    const parsed = ipaddr.parse(address);

    const normalized =
      parsed.kind() === "ipv6" &&
      (parsed as ipaddr.IPv6).isIPv4MappedAddress()
        ? (parsed as ipaddr.IPv6).toIPv4Address()
        : parsed;

    return normalized.range() === "unicast";
  } catch {
    return false;
  }
}

export async function validateWebhookUrl(
  input: string,
  resolver: DnsResolver = defaultResolver
): Promise<ValidatedWebhookTarget> {
  let url: URL;

  try {
    url = new URL(input);
  } catch {
    throw new Error("Invalid webhook URL");
  }

  if (url.protocol !== "https:") {
    throw new Error("Only HTTPS webhook URLs are allowed");
  }

  if (url.username || url.password) {
    throw new Error("Webhook URLs must not contain credentials");
  }

  if (url.port && url.port !== "443") {
    throw new Error("Only HTTPS port 443 is allowed");
  }

  if (url.hash) {
    throw new Error("Webhook URLs must not contain fragments");
  }

  const hostname = url.hostname
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .toLowerCase();

  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error("Local and internal hostnames are not allowed");
  }

  let addresses: ResolvedAddress[];

  if (ipaddr.isValid(hostname)) {
    addresses = [{
      address: hostname,
      family: ipaddr.parse(hostname).kind() === "ipv4" ? 4 : 6,
    }];
  } else {
    try {
      addresses = await resolver(hostname);
    } catch {
      throw new Error("Webhook hostname could not be resolved");
    }
  }

  if (addresses.length === 0) {
    throw new Error("Webhook hostname has no addresses");
  }

  for (const entry of addresses) {
    if (!isPublicAddress(entry.address)) {
      throw new Error("Webhook hostname resolves to a non-public address");
    }
  }

  const selected = addresses[0];

  return {
    url,
    hostname,
    address: selected.address,
    family: selected.family as 4 | 6,
  };
}
