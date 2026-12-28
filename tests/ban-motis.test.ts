import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BanMotisService,
  banMotisProviderKey,
  selectBanAddress,
  selectMotisItinerary,
} from "../src/worker/ban-motis";
import type { Env } from "../src/worker/env";
import { Repository } from "../src/worker/repository";
import type { TravelQueueMessage } from "../src/worker/travel";
import type { GeocodeResult } from "../src/shared/types";
import {
  destinationInputSchema,
  propertyCreateSchema,
  userLocationSchema,
} from "../src/shared/validation";
import { createTestDatabase, testEnv } from "./helpers";

function geocode(id: string, score: number): GeocodeResult {
  return {
    id,
    label: id,
    latitude: 48.85,
    longitude: 2.35,
    precision: "approximate",
    confidence: score,
    source_reference: id,
    result_type: "street",
  };
}

function mockFetch(
  handler: (url: URL, init?: RequestInit) => Response | Promise<Response>,
) {
  return vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input, init) => {
      const raw =
        input instanceof Request
          ? input.url
          : input instanceof URL
            ? input.href
            : input;
      return handler(new URL(raw), init);
    });
}

describe("sélection des candidats et itinéraires", () => {
  it("exige une revue pour une adresse BAN ambiguë et accepte un choix explicite", () => {
    const results = [geocode("ban-a", 0.68), geocode("ban-b", 0.67)];
    expect(() => selectBanAddress(results)).toThrowError(
      expect.objectContaining({ code: "ambiguous_address" }),
    );
    expect(selectBanAddress(results, "ban-b").id).toBe("ban-b");
    expect(selectBanAddress([geocode("ban-exact", 0.95)]).id).toBe("ban-exact");
  });

  it("choisit le MOTIS théorique le plus court et refuse le temps réel ou la marche seule", () => {
    const selected = selectMotisItinerary([
      {
        duration: 1200,
        startTime: "2027-01-05T08:30:00Z",
        endTime: "2027-01-05T08:50:00Z",
        legs: [{ mode: "BUS", realTime: true }],
      },
      {
        duration: 900,
        startTime: "2027-01-05T08:30:00Z",
        endTime: "2027-01-05T08:45:00Z",
        legs: [{ mode: "WALK", realTime: false }],
      },
      {
        duration: 1800,
        startTime: "2027-01-05T08:35:00Z",
        endTime: "2027-01-05T09:05:00Z",
        legs: [{ mode: "SUBWAY", realTime: false }],
      },
      {
        duration: 1500,
        startTime: "2027-01-05T08:30:00Z",
        endTime: "2027-01-05T08:55:00Z",
        legs: [{ mode: "BUS", realTime: false }],
      },
    ]);
    expect(selected?.duration).toBe(1500);
  });
});

describe("adaptateur BAN + Géoplateforme + MOTIS", () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let repository: Repository;
  let env: Env;
  let service: BanMotisService;
  let message: TravelQueueMessage;

  beforeEach(async () => {
    database = await createTestDatabase();
    env = {
      ...testEnv(database.db),
      TRAVEL_PROVIDER: "ban-motis",
      BAN_BASE_URL: "https://ban.test/search",
      GEOPF_NAVIGATION_URL: "https://geo.test/itineraire",
      GEOPF_DATA_VERSION: "2026-12-28",
      MOTIS_BASE_URL: "https://motis.test",
      MOTIS_API_TOKEN: "test-token",
      MOTIS_ENGINE_VERSION: "v2.11.4",
      MOTIS_GTFS_VERSION: "gtfs-54e6d4dd",
      MOTIS_OSM_VERSION: "osm-8f29d21e",
      MOTIS_GTFS_VALID_FROM: "2026-12-25T00:00:00Z",
      MOTIS_GTFS_VALID_UNTIL: "2027-01-26T23:59:59Z",
    };
    repository = new Repository(
      database.db,
      undefined,
      banMotisProviderKey(env),
    );
    service = new BanMotisService(
      env,
      repository,
      () => new Date("2027-01-05T08:30:00Z"),
    );
    const property = await repository.createProperty(
      propertyCreateSchema.parse({
        status_code: "to_visit",
        address_label: "1 rue du Test, Paris",
        price_eur: 800_000,
        surface_m2: 65,
        bedrooms: null,
        bedrooms_status: "unknown",
      }),
      "user",
    );
    await repository.addLocation(
      property.id,
      userLocationSchema.parse({
        version: property.version,
        normalized_address: "1 rue du Test, Paris",
        latitude: 48.849319,
        longitude: 2.337306,
        uncertainty_radius_m: 100,
        precision: "rooftop",
        source: "user",
        reason: "Fixture",
      }),
      "user",
    );
    const destination = await repository.createDestination(
      destinationInputSchema.parse({
        name: "Arrivée",
        address_label: "2 rue du Test, Paris",
        latitude: 48.852891,
        longitude: 2.367776,
      }),
      10,
    );
    message = (await repository.listTravelJobs()).find(
      (job) => job.destination_id === destination.id,
    )!;
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await database?.dispose();
  });

  it("conserve le score et le type BAN et sépare le cache par version", async () => {
    const spy = mockFetch((url) => {
      expect(url.hostname).toBe("ban.test");
      expect(url.searchParams.get("limit")).toBe("8");
      return Response.json({
        features: [
          {
            geometry: { coordinates: [2.321554, 48.867063] },
            properties: {
              label: "Place de la Concorde 75008 Paris",
              score: 0.68,
              banId: "ban-id",
              type: "street",
            },
          },
        ],
      });
    });
    const first = await service.searchAddress("Concorde Paris");
    expect(first[0]).toMatchObject({
      id: "ban-id",
      precision: "approximate",
      confidence: 0.68,
      result_type: "street",
    });
    expect(await service.searchAddress("Concorde Paris")).toEqual(first);
    expect(spy).toHaveBeenCalledTimes(1);

    env.MOTIS_GTFS_VERSION = "gtfs-nouvelle-version";
    const changed = new BanMotisService(env, repository);
    await changed.searchAddress("Concorde Paris");
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("calcule la marche seule avec Géoplateforme sans appeler MOTIS", async () => {
    const urls: URL[] = [];
    const spy = mockFetch((url) => {
      urls.push(url);
      return Response.json({
        resourceVersion: "2026-12-28",
        distance: 2510.5,
        duration: 2510,
      });
    });
    const result = await service.computeMode(message, "walk");
    expect(result).toMatchObject({
      status: "ok",
      mode: "walk",
      duration_seconds: 2510,
      distance_m: 2511,
      estimation: {
        provider: "geoplateforme",
        schedule_type: "theoretical",
        engine_version: "2026-12-28",
      },
    });
    expect(urls).toHaveLength(1);
    expect(urls[0]!.hostname).toBe("geo.test");
    expect(urls[0]!.searchParams.get("profile")).toBe("pedestrian");
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("calcule le multimodal MOTIS avec authentification et versions visibles", async () => {
    const urls: URL[] = [];
    const authorizations: Array<string | null> = [];
    const spy = mockFetch((url, init) => {
      urls.push(url);
      authorizations.push(new Headers(init?.headers).get("authorization"));
      return Response.json({
        direct: [],
        itineraries: [
          {
            duration: 3480,
            startTime: "2027-01-05T08:34:00Z",
            endTime: "2027-01-05T09:32:00Z",
            legs: [{ mode: "BUS", realTime: false }],
          },
          {
            duration: 2760,
            startTime: "2027-01-05T08:30:00Z",
            endTime: "2027-01-05T09:16:00Z",
            legs: [
              { mode: "WALK", realTime: false },
              { mode: "SUBWAY", realTime: false },
            ],
          },
        ],
      });
    });
    const result = await service.computeMode(message, "transit");
    expect(result).toMatchObject({
      status: "ok",
      mode: "transit",
      duration_seconds: 2760,
      distance_m: null,
      estimation: {
        provider: "motis",
        schedule_type: "theoretical",
        engine_version: "v2.11.4",
        gtfs_version: "gtfs-54e6d4dd",
        osm_version: "osm-8f29d21e",
        data_valid_until: "2027-01-26T23:59:59Z",
      },
    });
    expect(urls[0]!.searchParams.get("directModes")).toBe("");
    expect(urls[0]!.searchParams.get("transitModes")).toBe("TRANSIT");
    expect(authorizations).toEqual(["Bearer test-token"]);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it("distingue timeout, quota et réponse invalide", async () => {
    mockFetch(() => {
      throw new DOMException("timeout", "TimeoutError");
    });
    expect(await service.computeMode(message, "transit")).toMatchObject({
      status: "error",
      error_code: "motis_timeout",
    });
    vi.restoreAllMocks();

    mockFetch(() => Response.json({}, { status: 429 }));
    expect(await service.computeMode(message, "transit")).toMatchObject({
      status: "error",
      error_code: "motis_rate_limit",
    });
    vi.restoreAllMocks();

    mockFetch(
      () =>
        new Response("{", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    expect(await service.computeMode(message, "transit")).toMatchObject({
      status: "error",
      error_code: "motis_invalid_response",
    });
  });

  it("distingue absence de route et réponse temps réel", async () => {
    mockFetch(() => Response.json({ direct: [], itineraries: [] }));
    expect(await service.computeMode(message, "transit")).toMatchObject({
      status: "unavailable",
      error_code: "no_route",
    });
    vi.restoreAllMocks();

    mockFetch(() =>
      Response.json({
        direct: [],
        itineraries: [
          {
            duration: 1200,
            startTime: "2027-01-05T08:30:00Z",
            endTime: "2027-01-05T08:50:00Z",
            legs: [{ mode: "BUS", realTime: true }],
          },
        ],
      }),
    );
    expect(await service.computeMode(message, "transit")).toMatchObject({
      status: "unavailable",
      error_code: "no_route",
    });
  });

  it("refuse une donnée GTFS expirée avant tout appel", async () => {
    const spy = mockFetch(() => Response.json({}));
    const expired = new BanMotisService(
      env,
      repository,
      () => new Date("2027-01-27T08:30:00Z"),
    );
    expect(await expired.computeMode(message, "transit")).toMatchObject({
      status: "error",
      error_code: "motis_gtfs_expired",
    });
    expect(spy).not.toHaveBeenCalled();
  });

  it("refuse une version piétonne incohérente et un MOTIS distant non HTTPS", async () => {
    mockFetch(() =>
      Response.json({
        resourceVersion: "2026-12-27",
        distance: 1000,
        duration: 1000,
      }),
    );
    expect(await service.computeMode(message, "walk")).toMatchObject({
      status: "error",
      error_code: "geoplateforme_version_mismatch",
    });
    vi.restoreAllMocks();

    env.MOTIS_BASE_URL = "http://motis.example.com";
    const spy = mockFetch(() => Response.json({}));
    expect(await service.computeMode(message, "transit")).toMatchObject({
      status: "error",
      error_code: "mobility_insecure_url",
    });
    expect(spy).not.toHaveBeenCalled();
  });
});
