import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DVF_DEFAULT_SCORING_PROFILE,
  type DvfComparablesInput,
  type DvfRecomputeInput,
} from "../src/shared/dvf-comparables";
import type { PropertyDetail } from "../src/shared/types";
import {
  propertyCreateSchema,
  userLocationSchema,
} from "../src/shared/validation";
import {
  assertDvfOfficialUrl,
  DvfComparableService,
  parseDvfCsv,
  type DvfResourceDefinition,
} from "../src/worker/dvf-comparables";
import { Repository } from "../src/worker/repository";
import { createTestDatabase } from "./helpers";
import {
  DVF_TEST_DELIVERY,
  DVF_TEST_RESOURCE_ID,
  dvfCsv,
  dvfMetadata,
  dvfRow,
  dvfRows,
} from "./dvf-fixtures";

const resource: DvfResourceDefinition = {
  resource_id: DVF_TEST_RESOURCE_ID,
  title: "DVF fixture",
  period_start: "2021-01-01",
  period_end: "2026-12-31",
};
const datasetUrl =
  "https://www.data.gouv.fr/api/1/datasets/5cc1b94a634f4165e96436c1/";
const exportPrefix = `https://tabular-api.data.gouv.fr/api/resources/${DVF_TEST_RESOURCE_ID}/data/csv/`;

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let repository: Repository;
let property: PropertyDetail;
let service: DvfComparableService;
let calls: string[];
let currentTime: string;
let delivery: string;
let mode:
  | "ok"
  | "quota"
  | "timeout"
  | "network"
  | "http"
  | "redirect"
  | "invalid"
  | "lock";
let releaseLock: (() => void) | null;

beforeEach(async () => {
  database = await createTestDatabase();
  repository = new Repository(database.db);
  const created = await repository.createProperty(
    propertyCreateSchema.parse({
      status_code: "to_visit",
      address_label: "1 rue du Sujet, 75011 Paris",
      price_eur: 700_000,
      surface_m2: 70,
      bedrooms: 2,
      bedrooms_status: "confirmed",
    }),
    "user",
  );
  property = await repository.addLocation(
    created.id,
    userLocationSchema.parse({
      version: created.version,
      normalized_address: "1 rue du Sujet, 75011 Paris",
      latitude: 48.85,
      longitude: 2.35,
      uncertainty_radius_m: 25,
      precision: "rooftop",
      source: "fixture",
      reason: "Fixture DVF",
    }),
    "user",
  );
  calls = [];
  currentTime = "2026-12-28T12:00:00.000Z";
  delivery = DVF_TEST_DELIVERY;
  mode = "ok";
  releaseLock = null;
  const fetcher = async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const url = String(input);
    calls.push(url);
    if (init?.redirect !== "manual") {
      throw new TypeError("Unsupported redirect mode");
    }
    if (url === datasetUrl) {
      if (mode === "redirect") {
        return new Response(null, {
          status: 302,
          headers: { Location: "https://example.com/suite?latitude=1.23" },
        });
      }
      if (mode === "quota") {
        return new Response("quota", {
          status: 429,
          headers: { "Retry-After": "120" },
        });
      }
      if (mode === "timeout") throw new DOMException("Aborted", "AbortError");
      if (mode === "network") {
        throw new TypeError(
          "TLS certificate validation failed for https://www.data.gouv.fr/api/1/datasets/5cc1b94a634f4165e96436c1/?latitude=1.23&longitude=4.56",
        );
      }
      if (mode === "http") return new Response("interdit", { status: 403 });
      if (mode === "invalid") return new Response("not-json", { status: 200 });
      return Response.json({
        id: "5cc1b94a634f4165e96436c1",
        resources: [dvfMetadata(DVF_TEST_RESOURCE_ID, delivery)],
      });
    }
    if (url.startsWith(exportPrefix)) {
      if (mode === "lock") {
        await new Promise<void>((resolve) => {
          releaseLock = resolve;
        });
      }
      return new Response(dvfCsv(), {
        status: 200,
        headers: { "Content-Type": "text/csv" },
      });
    }
    throw new Error(`URL inattendue : ${url}`);
  };
  service = new DvfComparableService(database.db, repository, {
    fetchImpl: fetcher as typeof fetch,
    now: () => new Date(currentTime),
    resources: [resource],
  });
});

afterEach(async () => {
  releaseLock?.();
  await database?.dispose();
});

function input(): DvfComparablesInput {
  return {
    propertyId: property.id,
    limit: 5,
    profile: structuredClone(DVF_DEFAULT_SCORING_PROFILE),
  };
}

function recompute(key: string, refreshExtract = false): DvfRecomputeInput {
  return {
    ...input(),
    version: property.version,
    refreshExtract,
    idempotencyKey: key,
  };
}

describe("service de comparables DVF et caches D1", () => {
  it("parse le CSV officiel sans perdre les zéros, les guillemets ou les types", () => {
    const rows = parseDvfCsv(
      dvfCsv([
        dvfRow("mutation-csv", {
          __id: 99,
          adresse_nom_voie: 'RUE "A",\nBIS',
          code_postal: "075011",
          adresse_suffixe: null,
          surface_terrain: null,
        }),
      ]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      __id: 1,
      id_mutation: "mutation-csv",
      numero_disposition: "000001",
      adresse_nom_voie: 'RUE "A",\nBIS',
      code_postal: "075011",
      adresse_suffixe: null,
      surface_terrain: null,
      code_type_local: 2,
      valeur_fonciere: 700_000,
      latitude: 48.851,
    });
  });

  it("refuse un en-tête, une ligne ou des guillemets CSV invalides", () => {
    const header = dvfCsv([]).trim();
    const shortRow = Array.from({ length: 20 }, () => "x").join(",");
    for (const value of [
      "",
      header.replace("id_mutation", "colonne_inconnue"),
      `${header}\r\n${shortRow}`,
      `${header}\r\n"guillemet-ouvert`,
    ]) {
      expect(() => parseDvfCsv(value)).toThrowError(
        expect.objectContaining({ code: "dvf_invalid_response" }),
      );
    }
  });

  it("réutilise le résultat puis l’extrait, historise et rejoue sans réseau", async () => {
    const first = await service.get(input(), "agent");
    expect(first.cache_hit).toBe(false);
    expect(first.comparables).toHaveLength(5);
    expect(first.sources[0]).toMatchObject({
      extract_cache_hit: false,
      row_count: 7,
      status: "ok",
    });
    expect(calls).toHaveLength(2);

    const second = await service.get(input(), "agent");
    expect(second).toMatchObject({ cache_hit: true, cache_state: "hit" });
    expect(second.calculated_at).toBe(first.calculated_at);
    expect(calls).toHaveLength(2);

    currentTime = "2026-12-28T13:00:00.000Z";
    const recalculated = await service.recompute(
      recompute("dvf-recompute-0001"),
      "agent",
    );
    expect(recalculated).toMatchObject({
      cache_hit: false,
      cache_state: "recalculated",
      calculated_at: currentTime,
    });
    expect(recalculated.sources[0]?.extract_cache_hit).toBe(true);
    expect(calls).toHaveLength(3);
    expect(calls[2]).toBe(datasetUrl);

    const replay = await service.recompute(
      recompute("dvf-recompute-0001"),
      "agent",
    );
    expect(replay).toMatchObject({
      cache_hit: true,
      cache_state: "idempotent_replay",
      replayed: true,
    });
    expect(calls).toHaveLength(3);
    expect(await service.listHistory(property.id)).toHaveLength(2);

    const refreshed = await service.recompute(
      recompute("dvf-recompute-0002", true),
      "agent",
    );
    expect(refreshed.cache_state).toBe("extract_refreshed");
    expect(refreshed.sources[0]?.extract_cache_hit).toBe(false);
    expect(calls).toHaveLength(5);
    expect(await service.listHistory(property.id)).toHaveLength(3);

    await expect(
      service.recompute(recompute("dvf-recompute-0002", false), "agent"),
    ).rejects.toMatchObject({ status: 409 });
    expect(calls).toHaveLength(5);
  }, 20_000);

  it("détecte une nouvelle livraison, invalide l’ancien brut et renouvelle sa clé", async () => {
    await service.get(input());
    expect(calls).toHaveLength(2);
    delivery = "2026-12-28T00:00:00.000Z:fixture-v2";
    currentTime = "2026-12-28T13:00:00.000Z";
    const result = await service.recompute(recompute("dvf-delivery-0001"));
    expect(result.comparables[0]?.delivery).toBe(delivery);
    expect(result.sources[0]?.extract_cache_hit).toBe(false);
    expect(calls).toHaveLength(4);
    const extracts = await database.db
      .prepare("SELECT cache_key, delivery FROM dvf_extracts")
      .all<{ cache_key: string; delivery: string }>();
    expect(extracts.results).toHaveLength(1);
    expect(extracts.results?.map((row) => row.delivery)).toEqual([delivery]);
  }, 20_000);

  it("découvre un nouveau millésime sans figer les identifiants du catalogue", async () => {
    const futureResourceId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    currentTime = "2027-07-15T12:00:00.000Z";
    const dynamicCalls: string[] = [];
    const dynamicService = new DvfComparableService(database.db, repository, {
      now: () => new Date(currentTime),
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        dynamicCalls.push(url);
        if (url === datasetUrl) {
          return Response.json({
            id: "5cc1b94a634f4165e96436c1",
            resources: [
              {
                id: futureResourceId,
                title: "DVF 2027 (1er semestre)",
                last_modified: "2027-07-01T00:00:00.000Z",
                checksum: { value: "future-v1" },
              },
              {
                id: "d7933994-2c66-4131-a4da-cf7cd18040a4",
                title: "DVF janvier 2023 - juin 2027 - fichier unique",
                last_modified: "2027-07-01T00:00:00.000Z",
                checksum: { value: "excluded" },
              },
            ],
          });
        }
        if (
          url.startsWith(
            `https://tabular-api.data.gouv.fr/api/resources/${futureResourceId}/data/csv/`,
          )
        ) {
          return new Response(
            dvfCsv(
              dvfRows().map((row) => ({
                ...row,
                date_mutation: "2027-01-15",
              })),
            ),
            { status: 200, headers: { "Content-Type": "text/csv" } },
          );
        }
        throw new Error(`URL inattendue : ${url}`);
      }) as typeof fetch,
    });
    const result = await dynamicService.get(input());
    expect(result.comparables).toHaveLength(5);
    expect(result.sources).toHaveLength(1);
    expect(result.sources[0]).toMatchObject({
      resource_id: futureResourceId,
      title: "DVF 2027 (1er semestre)",
      status: "ok",
    });
    expect(result.comparables[0]?.date_mutation).toBe("2027-01-15");
    expect(dynamicCalls).toHaveLength(2);
  }, 20_000);

  it("structure quota, timeout, JSON invalide et conflit de version", async () => {
    mode = "quota";
    await expect(service.get(input())).rejects.toMatchObject({
      status: 429,
      code: "dvf_rate_limited",
      details: { retry_after: 120 },
    });
    mode = "timeout";
    await expect(service.get(input())).rejects.toMatchObject({
      status: 504,
      code: "dvf_source_timeout",
    });
    mode = "network";
    await expect(service.get(input())).rejects.toMatchObject({
      status: 502,
      code: "dvf_source_unavailable",
      message: "La source DVF est injoignable",
      details: {
        hostname: "www.data.gouv.fr",
        error_name: "TypeError",
        error_message:
          "TLS certificate validation failed for https://www.data.gouv.fr/api/1/datasets/5cc1b94a634f4165e96436c1/",
      },
    });
    mode = "http";
    await expect(service.get(input())).rejects.toMatchObject({
      status: 502,
      code: "dvf_source_unavailable",
      message: "La source DVF a répondu HTTP 403",
      details: { hostname: "www.data.gouv.fr", status: 403 },
    });
    mode = "redirect";
    await expect(service.get(input())).rejects.toMatchObject({
      status: 502,
      code: "dvf_invalid_redirect",
      message: "La source DVF a répondu par une redirection refusée",
      details: {
        hostname: "www.data.gouv.fr",
        status: 302,
        location_hostname: "example.com",
      },
    });
    mode = "invalid";
    await expect(service.get(input())).rejects.toMatchObject({
      status: 502,
      code: "dvf_invalid_response",
    });
    mode = "ok";
    await expect(
      service.recompute({ ...recompute("dvf-version-0001"), version: 1 }),
    ).rejects.toMatchObject({ status: 409 });
    const locks = await database.db
      .prepare("SELECT * FROM dvf_comparable_locks")
      .all();
    expect(locks.results).toHaveLength(0);
  }, 20_000);

  it("borne la taille du CSV avant parsing et cache", async () => {
    const limited = new DvfComparableService(database.db, repository, {
      now: () => new Date(currentTime),
      resources: [resource],
      maxExtractBytes: 64,
      fetchImpl: (async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url === datasetUrl) {
          return Response.json({
            id: "5cc1b94a634f4165e96436c1",
            resources: [dvfMetadata(DVF_TEST_RESOURCE_ID, delivery)],
          });
        }
        return new Response(dvfCsv(), {
          status: 200,
          headers: { "Content-Type": "text/csv" },
        });
      }) as typeof fetch,
    });
    await expect(limited.get(input())).rejects.toMatchObject({
      status: 502,
      code: "dvf_extract_too_large",
      details: { maximum_bytes: 64 },
    });
    expect(
      await database.db.prepare("SELECT * FROM dvf_extracts").all(),
    ).toMatchObject({ results: [] });
  });

  it("refuse un second calcul simultané sans dupliquer les appels", async () => {
    mode = "lock";
    const first = service.get(input());
    await vi.waitFor(() => {
      expect(calls.some((url) => url.startsWith(exportPrefix))).toBe(true);
    });
    await expect(service.get(input())).rejects.toMatchObject({
      status: 429,
      code: "dvf_calculation_in_progress",
    });
    releaseLock?.();
    const result = await first;
    expect(result.comparables).toHaveLength(5);
    expect(calls).toHaveLength(2);
  }, 20_000);

  it("exige une localisation et une allowlist officielle stricte", async () => {
    const withoutLocation = await repository.createProperty(
      propertyCreateSchema.parse({
        status_code: "to_visit",
        address_label: "Sans localisation",
        price_eur: 500_000,
        surface_m2: 50,
        bedrooms: null,
        bedrooms_status: "unknown",
      }),
      "user",
    );
    await expect(
      service.get({ ...input(), propertyId: withoutLocation.id }),
    ).rejects.toMatchObject({ status: 422, code: "dvf_location_required" });
    expect(calls).toHaveLength(0);
    for (const url of [
      "https://example.com/api/resources/x/data/csv/",
      "http://tabular-api.data.gouv.fr/api/resources/57ec266f-be5f-4daf-a9ce-b3af60391708/data/csv/",
      "https://tabular-api.data.gouv.fr.evil.test/api/resources/57ec266f-be5f-4daf-a9ce-b3af60391708/data/csv/",
      "https://tabular-api.data.gouv.fr/api/resources/57ec266f-be5f-4daf-a9ce-b3af60391708/data/json/",
      "https://www.data.gouv.fr/api/1/datasets/5cc1b94a634f4165e96436c1/resources/57ec266f-be5f-4daf-a9ce-b3af60391708/extra",
    ]) {
      expect(() => assertDvfOfficialUrl(url)).toThrowError(
        expect.objectContaining({ code: "dvf_url_blocked" }),
      );
    }
    expect(() => assertDvfOfficialUrl(datasetUrl)).not.toThrow();
    expect(() =>
      assertDvfOfficialUrl(`${exportPrefix}?columns=id_mutation`),
    ).not.toThrow();
  });
});
