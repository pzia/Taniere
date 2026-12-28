import { DomainError, ValidationError } from "./errors";

const blockedHostnames = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata.azure.internal",
  "instance-data",
  "kubernetes.default.svc",
]);
const blockedSuffixes = [".local", ".internal", ".lan", ".home.arpa", ".corp"];
const sensitiveQueryPattern =
  /(?:^|_)(?:token|secret|password|passwd|signature|sig|auth|authorization|cookie|session|credential|jwt|apikey|api_key|access_key|key)(?:$|_)/i;

export function parseBlockedDomains(value?: string): Set<string> {
  return new Set(
    (value ?? "")
      .split(",")
      .map((domain) =>
        domain
          .trim()
          .toLowerCase()
          .replace(/^\.+|\.+$/g, ""),
      )
      .filter(Boolean),
  );
}

function normalizedHostname(hostname: string): string {
  return hostname
    .trim()
    .toLowerCase()
    .replace(/^\[/, "")
    .replace(/\]$/, "")
    .replace(/\.$/, "");
}

export function isBlockedHostname(
  hostname: string,
  additionalDomains: ReadonlySet<string> = new Set(),
): boolean {
  const normalized = normalizedHostname(hostname);
  if (
    blockedHostnames.has(normalized) ||
    blockedSuffixes.some((suffix) => normalized.endsWith(suffix))
  ) {
    return true;
  }
  for (const domain of additionalDomains) {
    const blocked = normalizedHostname(domain);
    if (normalized === blocked || normalized.endsWith(`.${blocked}`)) {
      return true;
    }
  }
  return false;
}

type Ipv4 = [number, number, number, number];
type Ipv6 = [number, number, number, number, number, number, number, number];

function parseIpv4(value: string): Ipv4 | null {
  const parts = value.split(".");
  if (parts.length !== 4) return null;
  const numbers = parts.map((part) => {
    if (!/^\d{1,3}$/.test(part)) return Number.NaN;
    return Number(part);
  });
  return numbers.every(
    (part) => Number.isInteger(part) && part >= 0 && part <= 255,
  )
    ? (numbers as Ipv4)
    : null;
}

function isPublicIpv4(parts: Ipv4): boolean {
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127 || a >= 224) return false;
  if (a === 100 && b >= 64 && b <= 127) return false;
  if (a === 169 && b === 254) return false;
  if (a === 172 && b >= 16 && b <= 31) return false;
  if (a === 192 && b === 168) return false;
  if (a === 192 && b === 0 && c === 0) return false;
  if (a === 192 && b === 0 && c === 2) return false;
  if (a === 192 && b === 88 && c === 99) return false;
  if (a === 198 && (b === 18 || b === 19)) return false;
  if (a === 198 && b === 51 && c === 100) return false;
  if (a === 203 && b === 0 && c === 113) return false;
  return true;
}

function expandIpv6(value: string): number[] | null {
  let address = value.toLowerCase();
  const ipv4Start = address.lastIndexOf(":") + 1;
  const ipv4 = parseIpv4(address.slice(ipv4Start));
  if (ipv4) {
    address = `${address.slice(0, ipv4Start)}${((ipv4[0] << 8) | ipv4[1]).toString(16)}:${((ipv4[2] << 8) | ipv4[3]).toString(16)}`;
  } else if (address.includes(".")) {
    return null;
  }
  const halves = address.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves[1] ? halves[1].split(":") : [];
  if ([...left, ...right].some((part) => !/^[\da-f]{1,4}$/.test(part))) {
    return null;
  }
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  const parts = [
    ...left,
    ...Array(Math.max(0, missing)).fill("0"),
    ...right,
  ].map((part) => Number.parseInt(part || "0", 16));
  return parts.length === 8 ? parts : null;
}

export function isPublicIpAddress(value: string): boolean {
  const normalized = normalizedHostname(value);
  const ipv4 = parseIpv4(normalized);
  if (ipv4) return isPublicIpv4(ipv4);
  const parts = expandIpv6(normalized) as Ipv6 | null;
  if (!parts) return false;
  const [first, second, third, fourth] = parts;
  if ((first & 0xe000) !== 0x2000) return false;
  if (first === 0x2001 && second === 0x0db8) return false;
  if (first === 0x2001 && second < 0x0200) return false;
  if (first === 0x2002) {
    return isPublicIpv4([second >> 8, second & 0xff, third >> 8, third & 0xff]);
  }
  if (first === 0x64 && second === 0xff9b) {
    return isPublicIpv4([
      fourth >> 8,
      fourth & 0xff,
      parts[6]! >> 8,
      parts[6]! & 0xff,
    ]);
  }
  return true;
}

function assertNoSensitiveQuery(url: URL): void {
  for (const key of url.searchParams.keys()) {
    const normalized = key
      .replace(/([a-z\d])([A-Z])/g, "$1_$2")
      .replace(/-/g, "_");
    if (sensitiveQueryPattern.test(normalized)) {
      throw new ValidationError(
        "Les paramètres sensibles sont interdits dans les URL de détection",
      );
    }
  }
}

export function assertSafeUrlSync(
  value: string,
  base: string | undefined,
  additionalDomains: ReadonlySet<string>,
): URL {
  let url: URL;
  try {
    url = base ? new URL(value, base) : new URL(value);
  } catch {
    throw new ValidationError("URL de détection invalide");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    !url.hostname
  ) {
    throw new ValidationError(
      "Une URL HTTPS sans identifiant intégré est requise",
    );
  }
  assertNoSensitiveQuery(url);
  const hostname = normalizedHostname(url.hostname);
  if (
    isBlockedHostname(hostname, additionalDomains) ||
    (!isPublicIpAddress(hostname) &&
      /^\[?[\da-f:.\]]+$/i.test(hostname) &&
      hostname.includes(":"))
  ) {
    throw new DomainError(
      403,
      "listing_detection_ssrf_blocked",
      "Cette cible est bloquée par la politique réseau",
      { hostname },
    );
  }
  if (
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) &&
    !isPublicIpAddress(hostname)
  ) {
    throw new DomainError(
      403,
      "listing_detection_ssrf_blocked",
      "Cette adresse IP est bloquée par la politique réseau",
      { hostname },
    );
  }
  return url;
}

export function sanitizeUrlForDisplay(value: string): string {
  const url = new URL(value);
  return `${url.origin}${url.pathname}`;
}
