import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LISTING_SOURCE_DOMAINS,
  listListingSourceDomains,
  normalizeListingSourceDomain,
} from "../src/shared/listing-source-domains";
import { propertyCreateSchema } from "../src/shared/validation";
import { AuthService } from "../src/worker/auth";
import type { Env } from "../src/worker/env";
import { handleMcp } from "../src/worker/mcp";
import { Repository } from "../src/worker/repository";
import { createTestDatabase, testEnv } from "./helpers";

describe("catalogue de domaines pour agent externe", () => {
  it("contient des domaines uniques et uniquement des pages générales HTTPS", () => {
    const domains = LISTING_SOURCE_DOMAINS.map((source) => source.domain);
    expect(new Set(domains).size).toBe(domains.length);
    expect(domains).toHaveLength(48);
    for (const source of LISTING_SOURCE_DOMAINS) {
      const url = new URL(source.homepage_url);
      expect(url.protocol).toBe("https:");
      expect(normalizeListingSourceDomain(source.homepage_url)).toBe(
        source.domain,
      );
      expect(source.homepage_url).not.toMatch(
        /annonce_\d+|\/biens\/|\/property\/|ref-[a-z]+-\d+|V\d+PA/i,
      );
    }
    expect(listListingSourceDomains().domains).toHaveLength(19);
    expect(
      listListingSourceDomains({ includeCandidates: true }).domains,
    ).toHaveLength(47);
  });

  it("enrichit le catalogue avec les domaines Taniere sans les déclarer vérifiés", () => {
    const result = listListingSourceDomains({
      taniere: {
        domains: [
          "https://www.john-taylor.com/france/sale/flat/V0000PA/",
          "agence-inconnue.example",
          "share.google",
        ],
        invalidUrlCount: 2,
      },
    });
    expect(result.mode).toBe("external_agent");
    expect(result.collected_by_taniere).toBe(false);
    expect(result.added_from_taniere).toEqual(["agence-inconnue.example"]);
    expect(result.ignored_invalid_url_count).toBe(2);
    expect(result.domains).toContain("john-taylor.com");
    expect(result.domains).toContain("agence-inconnue.example");
    expect(result.domains).not.toContain("share.google");
    expect(result.domains).not.toContain("junot.fr");
    expect(result.sources).toContainEqual(
      expect.objectContaining({
        domain: "john-taylor.com",
        origin: "parameterized",
        present_in_taniere: true,
      }),
    );
    expect(result.sources).toContainEqual(
      expect.objectContaining({
        domain: "agence-inconnue.example",
        status: "discovered",
        origin: "taniere",
        present_in_taniere: true,
        homepage_url: "https://agence-inconnue.example/",
      }),
    );
    expect(JSON.stringify(result)).not.toContain("V0000PA");
    expect(
      listListingSourceDomains({ includeCandidates: true }).domains,
    ).toContain("junot.fr");
  });

  it("inclut une candidate paramétrée lorsqu’elle est déjà présente dans Taniere", () => {
    const result = listListingSourceDomains({
      taniere: { domains: ["https://www.junot.fr/fr/"] },
    });
    expect(result.domains).toContain("junot.fr");
    expect(result.added_from_taniere).toEqual([]);
    expect(result.sources).toContainEqual(
      expect.objectContaining({
        domain: "junot.fr",
        status: "candidate",
        origin: "parameterized",
        present_in_taniere: true,
      }),
    );
  });

  it("normalise les hôtes et refuse les valeurs illisibles", () => {
    expect(
      normalizeListingSourceDomain("HTTPS://WWW.Exemple.COM.:443/annonce"),
    ).toBe("exemple.com");
    expect(normalizeListingSourceDomain("not a valid host")).toBeNull();
    expect(normalizeListingSourceDomain("ftp://exemple.com")).toBeNull();
  });
});

describe("outil MCP list_listing_source_domains", () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let env: Env;
  let repository: Repository;
  let secret: string;

  beforeEach(async () => {
    database = await createTestDatabase();
    env = testEnv(database.db);
    repository = new Repository(database.db);
    secret = (
      await new AuthService(database.db, env).createAgentKey("domain-test")
    ).secret;
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await database?.dispose();
  });

  async function call(arguments_: Record<string, unknown>) {
    const response = await handleMcp(
      new Request("https://taniere.test/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: {
            name: "list_listing_source_domains",
            arguments: arguments_,
          },
        }),
      }),
      env,
      repository,
    );
    return (await response.json()) as {
      result?: {
        isError?: boolean;
        structuredContent?: Record<string, unknown>;
      };
    };
  }

  it("lit les domaines D1 sans réseau et ne retourne aucune URL de fiche", async () => {
    const property = await repository.createProperty(
      propertyCreateSchema.parse({
        status_code: "to_visit",
        address_label: "Fixture de domaine",
        price_eur: 500_000,
        surface_m2: 50,
        bedrooms: null,
        bedrooms_status: "unknown",
        urls: [
          "https://www.john-taylor.com/france/sale/flat/V0000PA/",
          "https://agence-inconnue.example/annonces/123",
          "https://share.google/raccourci",
        ],
      }),
      "user",
    );
    await database.db
      .prepare(
        "INSERT INTO property_urls (id, property_id, url, position, created_at) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        crypto.randomUUID(),
        property.id,
        "https://",
        20,
        "2026-12-29T00:00:00.000Z",
      )
      .run();
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const response = await call({});
    const content = response.result?.structuredContent;
    expect(response.result?.isError).toBe(false);
    expect(content).toMatchObject({
      mode: "external_agent",
      collected_by_taniere: false,
      added_from_taniere: ["agence-inconnue.example"],
      ignored_invalid_url_count: 1,
    });
    expect(content?.domains).toContain("john-taylor.com");
    expect(content?.domains).toContain("agence-inconnue.example");
    expect(content?.domains).not.toContain("share.google");
    expect(JSON.stringify(content)).not.toContain("V0000PA");
    expect(JSON.stringify(content)).not.toContain("/annonces/123");
    expect(JSON.stringify(content)).not.toContain("raccourci");
    expect(fetchSpy).not.toHaveBeenCalled();

    const withCandidates = await call({ include_candidates: true });
    expect(withCandidates.result?.structuredContent?.domains).toContain(
      "junot.fr",
    );
    const invalid = await call({ include_candidates: "oui" });
    expect(invalid.result?.isError).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
