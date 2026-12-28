import { describe, expect, it } from "vitest";
import { parseListingPhotos } from "../src/worker/listing-photo-parser";
import { parseBlockedDomains } from "../src/worker/network-guard";

const fixture = `
<html><head>
  <meta property="og:image" content="https://images.test/og.jpg?utm_source=newsletter">
  <meta property="og:image:alt" content="Façade &amp; jardin">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="800">
  <script type="application/ld+json">
    {"@graph":[{"@type":"ImageObject","contentUrl":"/jsonld.jpg","caption":"Salon","width":1024,"height":768}]}
  </script>
  <script type="application/ld+json">{invalid json}</script>
</head><body>
  <img src="/double.jpg" data-src="https://images.test/lazy.jpg"
    srcset="https://images.test/small.jpg 640w, https://images.test/large.jpg 1600w"
    alt="Chambre" width="1600" height="900">
  <img src="https://images.test/og.jpg?utm_source=newsletter" alt="Façade &amp; jardin">
  <img src="https://images.test/logo.png" alt="Logo">
  <img src="data:image/png;base64,AAAA">
  <img src="https://images.test/private.jpg?token=secret">
  <a href="/gallery/sejour.jpg" data-lightbox="gallery" title="Séjour">Voir</a>
  <a href="https://blocked.test/tracker.jpg">Tracker</a>
</body></html>
`;

describe("parseur de photos d’annonce", () => {
  it("extrait, normalise et déduplique toutes les sources sans exécuter de code", () => {
    const result = parseListingPhotos(
      fixture,
      "https://listings.test/apartment?utm_campaign=test#top",
      parseBlockedDomains("blocked.test"),
    );
    const urls = result.candidates.map((candidate) => candidate.url);
    expect(urls).toEqual(
      expect.arrayContaining([
        "https://images.test/og.jpg",
        "https://listings.test/jsonld.jpg",
        "https://listings.test/double.jpg",
        "https://images.test/lazy.jpg",
        "https://images.test/small.jpg",
        "https://images.test/large.jpg",
        "https://listings.test/gallery/sejour.jpg",
      ]),
    );
    expect(
      urls.filter((url) => url === "https://images.test/og.jpg"),
    ).toHaveLength(1);
    expect(urls.some((url) => url.includes("logo"))).toBe(false);
    expect(urls.some((url) => url.includes("token"))).toBe(false);
    expect(urls.some((url) => url.includes("blocked.test"))).toBe(false);
    expect(urls.some((url) => url.startsWith("data:"))).toBe(false);
    expect(
      result.candidates.every(
        (candidate) => candidate.page_url === "https://listings.test/apartment",
      ),
    ).toBe(true);
    expect(result.candidates.map((candidate) => candidate.position)).toEqual(
      result.candidates.map((_, index) => index),
    );
    expect(
      result.candidates.find((candidate) => candidate.url.endsWith("og.jpg")),
    ).toMatchObject({
      alt: "Façade & jardin",
      width: 1200,
      height: 800,
    });
    expect(
      result.candidates.find((candidate) =>
        candidate.url.endsWith("jsonld.jpg"),
      ),
    ).toMatchObject({
      alt: "Salon",
      width: 1024,
      height: 768,
    });
    expect(result.warnings.join(" ")).toContain("JSON-LD");
    expect(result.warnings.join(" ")).toContain("ignorée");
  });

  it("respecte la limite et signale une absence de candidats", () => {
    const limited = parseListingPhotos(
      fixture,
      "https://listings.test/apartment",
      new Set(),
      3,
    );
    expect(limited.candidates).toHaveLength(3);
    const empty = parseListingPhotos(
      '<html><img src="https://images.test/logo.png"></html>',
      "https://listings.test/apartment",
    );
    expect(empty.candidates).toEqual([]);
  });
});
