import { describe, expect, it } from "vitest";
import {
  assertSafeUrlSync,
  isBlockedHostname,
  isPublicIpAddress,
  parseBlockedDomains,
  sanitizeUrlForDisplay,
} from "../src/worker/network-guard";

describe("politique réseau des détections de photos", () => {
  it("accepte uniquement des IP publiques dans les plages testées", () => {
    for (const ip of ["93.184.216.34", "8.8.8.8", "2001:4860:4860::8888"]) {
      expect(isPublicIpAddress(ip)).toBe(true);
    }
    for (const ip of [
      "0.0.0.0",
      "10.0.0.1",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "192.168.1.1",
      "192.0.2.1",
      "198.18.0.1",
      "198.51.100.1",
      "203.0.113.1",
      "224.0.0.1",
      "::",
      "::1",
      "fc00::1",
      "fe80::1",
      "ff02::1",
      "2001:db8::1",
      "2001:0::1",
      "2002:7f00:1::",
      "::ffff:127.0.0.1",
      "not-an-ip",
    ]) {
      expect(isPublicIpAddress(ip)).toBe(false);
    }
  });

  it("blackliste les domaines sensibles et leurs sous-domaines", () => {
    const blocked = parseBlockedDomains(" blocked.test, .example.org ");
    expect(isBlockedHostname("localhost", blocked)).toBe(true);
    expect(isBlockedHostname("service.internal", blocked)).toBe(true);
    expect(isBlockedHostname("metadata.google.internal", blocked)).toBe(true);
    expect(isBlockedHostname("blocked.test", blocked)).toBe(true);
    expect(isBlockedHostname("cdn.blocked.test", blocked)).toBe(true);
    expect(isBlockedHostname("example.org", blocked)).toBe(true);
    expect(isBlockedHostname("listings.test", blocked)).toBe(false);
  });

  it("normalise les URL relatives et retire les query strings des audits", () => {
    const url = assertSafeUrlSync(
      "/photo.jpg?utm_source=newsletter#gallery",
      "https://listings.test/apartments/1",
      new Set(),
    );
    expect(url.toString()).toBe(
      "https://listings.test/photo.jpg?utm_source=newsletter#gallery",
    );
    expect(sanitizeUrlForDisplay(url.toString())).toBe(
      "https://listings.test/photo.jpg",
    );
    expect(
      assertSafeUrlSync("https://93.184.216.34/image.jpg", undefined, new Set())
        .hostname,
    ).toBe("93.184.216.34");
  });

  it("refuse schémas, identifiants, IP privées, domaines bloqués et secrets", () => {
    for (const value of [
      "http://listings.test/image.jpg",
      "https://user:pass@listings.test/image.jpg",
      "https://127.0.0.1/image.jpg",
      "https://[::1]/image.jpg",
      "https://localhost/image.jpg",
      "https://cdn.blocked.test/image.jpg",
    ]) {
      expect(() =>
        assertSafeUrlSync(
          value,
          undefined,
          parseBlockedDomains("blocked.test"),
        ),
      ).toThrow();
    }
    for (const query of [
      "api_key=secret",
      "apiKey=secret",
      "token=secret",
      "authToken=secret",
    ]) {
      expect(() =>
        assertSafeUrlSync(
          `https://listings.test/image.jpg?${query}`,
          undefined,
          new Set(),
        ),
      ).toThrow(/paramètres sensibles/);
    }
  });
});
