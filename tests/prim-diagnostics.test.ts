import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../src/worker/env";
import type { Repository } from "../src/worker/repository";
import {
  formatPrimDateTime,
  PrimService,
  primJourneyParameters,
} from "../src/worker/travel";
import {
  classifyPrimFailure,
  sanitizePrimText,
  sanitizePrimUrl,
} from "../src/worker/prim-diagnostics";
import { createTestDatabase, testEnv } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let env: Env;
let repository: Repository;
let consoleError: ReturnType<typeof vi.spyOn>;

beforeEach(async () => {
  database = await createTestDatabase();
  env = testEnv(database.db);
  env.PRIM_API_KEY = "cle-prim-secrete-de-test";
  env.PRIM_BASE_URL = "https://prim.example/marketplace/v2/navitia";
  repository = {
    getCachedGeocode: async () => null,
    setCachedGeocode: async () => undefined,
  } as unknown as Repository;
  consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await database?.dispose();
});

function service(): PrimService {
  return new PrimService(env, repository);
}

function diagnosticLog(): Record<string, unknown> {
  const call = consoleError.mock.calls.find(
    ([message]: unknown[]) => message === "PRIM diagnostic",
  );
  expect(call).toBeDefined();
  return JSON.parse(String(call?.[1])) as Record<string, unknown>;
}

describe("paramètres Navitia PRIM", () => {
  const coordinates = {
    locationLongitude: 2.268,
    locationLatitude: 48.884,
    destinationLongitude: 2.312,
    destinationLatitude: 48.875,
  };

  it("formate la date en heure de Paris en hiver comme en été", () => {
    expect(formatPrimDateTime(new Date("2027-01-05T07:30:00Z"))).toBe(
      "20270105T083000",
    );
    expect(formatPrimDateTime(new Date("2027-07-05T06:30:00Z"))).toBe(
      "20270705T083000",
    );
  });

  it("reproduit les paramètres multimodaux du script validé", () => {
    const parameters = primJourneyParameters(
      coordinates,
      new Date("2027-01-05T07:00:00Z"),
      "transit",
    );
    expect(Object.fromEntries(parameters)).toEqual({
      from: "2.268;48.884",
      to: "2.312;48.875",
      datetime: "20270105T080000",
      datetime_represents: "departure",
      data_freshness: "base_schedule",
      count: "3",
      "first_section_mode[]": "walking",
      "last_section_mode[]": "walking",
    });
    expect(parameters.has("direct_path")).toBe(false);
  });

  it("conserve une marche seule distincte du multimodal", () => {
    const parameters = primJourneyParameters(
      coordinates,
      new Date("2027-01-05T07:00:00Z"),
      "walk",
    );
    expect(parameters.get("direct_path")).toBe("only");
    expect(parameters.get("first_section_mode[]")).toBe("walking");
    expect(parameters.get("last_section_mode[]")).toBe("walking");
  });
});

describe("diagnostics PRIM assainis", () => {
  it("masque les secrets dans les URL et les extraits bornés", () => {
    const secret = "cle-prim-secrete-de-test";
    const url = sanitizePrimUrl(
      `https://user:mot-de-passe@prim.example/places?q=Concorde&apikey=${secret}&token=jeton#fragment`,
    );
    expect(url).toContain("q=Concorde");
    expect(url).not.toContain(secret);
    expect(url).not.toContain("mot-de-passe");
    expect(url).not.toContain("jeton");
    expect(url).not.toContain("fragment");

    const excerpt = sanitizePrimText(
      JSON.stringify({
        apikey: secret,
        cookie: "cookie-secret",
        authorization: "Bearer jeton-secret",
      }),
    );
    expect(excerpt).not.toContain(secret);
    expect(excerpt).not.toContain("cookie-secret");
    expect(excerpt).not.toContain("jeton-secret");
    expect(sanitizePrimText("x".repeat(1000))).toHaveLength(500);
  });

  it("distingue un filtrage probable et conserve les identifiants utiles sans secret", async () => {
    const apiKey = env.PRIM_API_KEY!;
    const cookie = "cookie-secret-de-test";
    const fetchMock = vi.fn(
      async () =>
        new Response(
          `<html>Cloudflare challenge apikey=${apiKey} cookie=${cookie}</html>`,
          {
            status: 403,
            headers: {
              "Content-Type": "text/html",
              "cf-ray": "ray-de-test",
              "cf-mitigated": "challenge",
              "navitia-request-id": "navitia-de-test",
              "x-ratelimit-remaining-day": "999",
              "x-ratelimit-limit-day": "1000",
              "set-cookie": cookie,
            },
          },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    let error: unknown;
    try {
      await service().searchAddress("Concorde");
    } catch (caught) {
      error = caught;
    }
    expect(error).toMatchObject({
      status: 502,
      code: "prim_filtering",
      details: { category: "filtering", upstream_status: 403 },
    });
    const serializedError = JSON.stringify(error);
    expect(serializedError).not.toContain(apiKey);
    expect(serializedError).not.toContain(cookie);

    const diagnostic = diagnosticLog();
    const serializedLog = JSON.stringify(diagnostic);
    expect(serializedLog).not.toContain(apiKey);
    expect(serializedLog).not.toContain(cookie);
    expect(diagnostic).toMatchObject({
      environment: "test",
      method: "GET",
      authentication_header: "apikey",
      credential_present: true,
      credential_source: "environment",
      category: "filtering",
      status: 403,
      content_type: "text/html",
      headers: {
        "cf-ray": "ray-de-test",
        "cf-mitigated": "challenge",
        "navitia-request-id": "navitia-de-test",
        "x-ratelimit-remaining-day": "999",
        "x-ratelimit-limit-day": "1000",
      },
    });
    expect(String(diagnostic.url)).toContain("q=Concorde");
    expect(String(diagnostic.body_excerpt).length).toBeLessThanOrEqual(500);
    expect(diagnostic.body_truncated).toBe(false);
    expect(serializedLog).not.toContain("set-cookie");
  });

  it("distingue authentification, quota, indisponibilité et erreur amont", async () => {
    const cases = [
      {
        response: () =>
          Response.json(
            { error: "invalid api key" },
            { status: 401, headers: { "Content-Type": "application/json" } },
          ),
        code: "prim_authentication",
        category: "authentication",
        status: 502,
      },
      {
        response: () => Response.json({ error: "quota" }, { status: 429 }),
        code: "prim_quota",
        category: "quota",
        status: 429,
      },
      {
        response: () => new Response("indisponible", { status: 503 }),
        code: "prim_unavailable",
        category: "unavailable",
        status: 503,
      },
      {
        response: () => new Response("refus", { status: 403 }),
        code: "prim_error",
        category: "upstream",
        status: 502,
      },
    ];
    for (const testCase of cases) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => testCase.response()),
      );
      await expect(service().searchAddress("Concorde")).rejects.toMatchObject({
        code: testCase.code,
        status: testCase.status,
        details: { category: testCase.category },
      });
    }

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("réseau indisponible");
      }),
    );
    await expect(service().searchAddress("Concorde")).rejects.toMatchObject({
      code: "prim_unavailable",
      status: 503,
      details: { category: "unavailable", upstream_status: null },
    });
  });

  it("ne journalise pas une réponse PRIM valide", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ places: [] })),
    );
    await expect(service().searchAddress("Concorde")).resolves.toEqual([]);
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("ne déduit pas un filtrage du seul cf-ray", () => {
    const headers = new Headers({ "cf-ray": "ray-present" });
    expect(classifyPrimFailure(403, headers, "refus")).toBe("upstream");
  });
});
