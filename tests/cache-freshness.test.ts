import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MAX_CACHE_TTL_SECONDS,
  cacheTtlSeconds,
  getDataVersion,
  hashText,
  isoFromNow,
  now,
  stableJson,
} from "../src/worker/db";
import { Repository } from "../src/worker/repository";
import { consumeTravelMessage } from "../src/worker/travel-consumer";
import {
  destinationInputSchema,
  propertyCreateSchema,
  userLocationSchema,
} from "../src/shared/validation";
import type { Destination, PropertyLocation } from "../src/shared/types";
import { createTestDatabase, propertyFactory, testEnv } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let repository: Repository;

beforeEach(async () => {
  database = await createTestDatabase();
  repository = new Repository(database.db);
});

afterEach(async () => {
  await database?.dispose();
});

const propertyInput = {
  status_code: "to_visit",
  address_label: "10 rue du Cache, Paris",
  price_eur: 800_000,
  surface_m2: 65,
  bedrooms: null,
  bedrooms_status: "unknown",
} as const;

async function createPropertyWithLocation(): Promise<{
  propertyId: string;
  location: PropertyLocation;
  version: number;
}> {
  const property = await repository.createProperty(
    propertyCreateSchema.parse(propertyInput),
    "user",
  );
  const withLocation = await repository.addLocation(
    property.id,
    userLocationSchema.parse({
      version: property.version,
      normalized_address: "10 rue du Cache, Paris",
      latitude: 48.85,
      longitude: 2.35,
      uncertainty_radius_m: 200,
      precision: "approximate",
      source: "test",
      reason: "Test de fraîcheur",
      reported_confidence: 0.8,
    }),
    "user",
  );
  return {
    propertyId: property.id,
    location: withLocation.location!,
    version: withLocation.version,
  };
}

async function createDestination(): Promise<Destination> {
  const destination = await repository.createDestination(
    destinationInputSchema.parse({
      name: "Travail",
      address_label: "1 place de Test, Paris",
      latitude: 48.86,
      longitude: 2.36,
    }),
    10,
  );
  await database.db.prepare("DELETE FROM travel_jobs").run();
  return destination;
}

async function putTravel(
  location: PropertyLocation,
  destination: Destination,
  mode: "walk" | "transit",
  duration: number,
  expiresAt = isoFromNow(3600),
  context = "default",
  destinationVersion = destination.version,
): Promise<void> {
  await database.db
    .prepare(
      `INSERT INTO travel_estimations (
        id, location_id, destination_id, destination_version, mode, context_key,
        duration_seconds, distance_m, status, fetched_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ok', ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      location.id,
      destination.id,
      destinationVersion,
      mode,
      context,
      duration,
      1000,
      now(),
      expiresAt,
    )
    .run();
}

function travelFilters(destination: Destination, context = "default") {
  return {
    candidates_only: true,
    destination_limits: [{ destination_id: destination.id, max_seconds: 3600 }],
    travel_context: context,
    sort: "updated_desc" as const,
  };
}

describe("fraîcheur des listes et des caches", () => {
  it("ignore une liste complète déjà présente dans l’ancien cache", async () => {
    const property = await repository.createProperty(
      propertyCreateSchema.parse(propertyInput),
      "user",
    );
    const filters = {
      candidates_only: true,
      destination_limits: [],
      travel_context: "default",
      sort: "updated_desc" as const,
    };
    const cacheKey = await hashText(stableJson(filters));
    await database.db
      .prepare(
        `INSERT INTO property_list_cache (cache_key, response_json, data_version, expires_at)
        VALUES (?, ?, ?, ?)`,
      )
      .bind(
        cacheKey,
        JSON.stringify([propertyFactory({ id: "ancienne-liste" })]),
        await getDataVersion(database.db),
        isoFromNow(3600),
      )
      .run();

    const result = await repository.listProperties(filters);
    expect(result.map((item) => item.id)).toEqual([property.id]);
  });

  it("borne le géocodage à sept jours et refuse une entrée expirée", async () => {
    const results = [
      {
        id: "adresse-1",
        label: "Paris",
        latitude: 48.85,
        longitude: 2.35,
        precision: "approximate" as const,
        confidence: null,
        source_reference: null,
      },
    ];
    await repository.setCachedGeocode(
      "cle-geocodage",
      results,
      MAX_CACHE_TTL_SECONDS + 1000,
    );
    const row = await database.db
      .prepare("SELECT expires_at FROM geocode_cache WHERE query_key = ?")
      .bind("cle-geocodage")
      .first<{ expires_at: string }>();
    const remaining = Date.parse(row!.expires_at) - Date.now();
    expect(remaining).toBeLessThanOrEqual(MAX_CACHE_TTL_SECONDS * 1000);
    expect(remaining).toBeGreaterThan(MAX_CACHE_TTL_SECONDS * 1000 - 5000);
    expect(await repository.getCachedGeocode("cle-geocodage")).toEqual(results);

    await database.db
      .prepare("UPDATE geocode_cache SET expires_at = ? WHERE query_key = ?")
      .bind(isoFromNow(-1), "cle-geocodage")
      .run();
    expect(await repository.getCachedGeocode("cle-geocodage")).toBeNull();
    expect(cacheTtlSeconds(MAX_CACHE_TTL_SECONDS)).toBe(604800);
    expect(cacheTtlSeconds(MAX_CACHE_TTL_SECONDS + 1)).toBe(604800);
    expect(cacheTtlSeconds(0)).toBe(0);
    expect(cacheTtlSeconds(-1)).toBe(0);
    expect(cacheTtlSeconds(Number.NaN)).toBe(0);
    expect(cacheTtlSeconds(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it("réutilise une paire valide, expire les trajets et évite les tâches dupliquées", async () => {
    const { location } = await createPropertyWithLocation();
    const destination = await createDestination();
    await putTravel(location, destination, "walk", 1200);
    await putTravel(location, destination, "transit", 1800);

    expect(await repository.recomputeTravel("default")).toEqual([]);
    const valid = await repository.listProperties(travelFilters(destination));
    expect(valid).toHaveLength(1);
    expect(valid[0]!.travel[0]).toMatchObject({
      duration_seconds: 1200,
      best_mode: "walk",
      partial: false,
      threshold_passed: true,
    });

    await database.db
      .prepare("UPDATE travel_estimations SET expires_at = ?")
      .bind(isoFromNow(-1))
      .run();
    expect(
      await repository.listProperties(travelFilters(destination)),
    ).toHaveLength(0);
    expect(await repository.listTravelJobs()).toHaveLength(0);
    const jobs = await repository.recomputeTravel("default");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      location_id: location.id,
      destination_id: destination.id,
      destination_version: destination.version,
      context_key: "default",
      status: "pending",
    });

    await repository.recomputeTravel("default");
    await repository.listProperties(travelFilters(destination));
    expect(await repository.listTravelJobs()).toHaveLength(1);
  });

  it("invalide immédiatement une localisation, une version ou un contexte changé", async () => {
    const { propertyId, location, version } =
      await createPropertyWithLocation();
    const destination = await createDestination();
    await putTravel(location, destination, "walk", 1200);
    await putTravel(location, destination, "transit", 1800);

    await database.db
      .prepare("UPDATE destinations SET version = version + 1 WHERE id = ?")
      .bind(destination.id)
      .run();
    expect(
      await repository.listProperties(travelFilters(destination)),
    ).toHaveLength(0);

    await database.db
      .prepare("UPDATE destinations SET version = ? WHERE id = ?")
      .bind(destination.version, destination.id)
      .run();
    expect(
      await repository.listProperties(travelFilters(destination, "soir")),
    ).toHaveLength(0);

    const moved = await repository.addLocation(
      propertyId,
      userLocationSchema.parse({
        version,
        normalized_address: "20 rue Nouvelle, Paris",
        latitude: 48.87,
        longitude: 2.37,
        uncertainty_radius_m: 200,
        precision: "approximate",
        source: "test",
        reason: "Changement de localisation",
      }),
      "user",
    );
    expect(moved.location!.id).not.toBe(location.id);
    expect(
      await repository.listProperties(travelFilters(destination)),
    ).toHaveLength(0);
  });

  it("ne rappelle aucun fournisseur pour un ancien message ou un mode encore valide", async () => {
    const { location } = await createPropertyWithLocation();
    const destination = await createDestination();
    await putTravel(location, destination, "transit", 1800);
    const jobs = await repository.recomputeTravel();
    expect(jobs).toHaveLength(1);
    const env = testEnv(database.db);
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValue(new Error("appel PRIM inattendu"));
    const staleJob = { ...jobs[0]!, provider_key: "ban-motis:v2" };
    await database.db
      .prepare("UPDATE travel_jobs SET provider_key = ? WHERE id = ?")
      .bind(staleJob.provider_key, staleJob.id)
      .run();
    try {
      await consumeTravelMessage(staleJob, env, repository);
      expect(fetchSpy).not.toHaveBeenCalled();
      const stored = await database.db
        .prepare(
          "SELECT duration_seconds FROM travel_estimations WHERE location_id = ? AND mode = 'transit'",
        )
        .bind(location.id)
        .first<{ duration_seconds: number }>();
      expect(stored?.duration_seconds).toBe(1800);
      expect((await repository.listTravelJobs())[0]?.last_error).toContain(
        "fournisseur de mobilité obsolète",
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("isole les versions fournisseur et conserve le rollback PRIM", async () => {
    const { location } = await createPropertyWithLocation();
    const destination = await createDestination();
    await putTravel(location, destination, "walk", 1200);
    await putTravel(location, destination, "transit", 1800);
    const motisRepository = new Repository(
      database.db,
      undefined,
      "ban-motis:v2",
    );

    expect(
      await motisRepository.listProperties(travelFilters(destination)),
    ).toHaveLength(0);
    const jobs = await motisRepository.recomputeTravel("default");
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.provider_key).toBe("ban-motis:v2");
    expect(
      await repository.listProperties(travelFilters(destination)),
    ).toHaveLength(1);

    for (const [mode, duration] of [
      ["walk", 1300],
      ["transit", 1900],
    ] as const) {
      await motisRepository.recordTravelResult(
        jobs[0]!,
        {
          mode,
          status: "ok",
          duration_seconds: duration,
          distance_m: null,
          departure_at: null,
          arrival_at: null,
          error_message: null,
          estimation: {
            provider: "motis",
            schedule_type: "theoretical",
            requested_at: "2027-01-05T08:30:00.000Z",
            engine_version: "v2",
            gtfs_version: "gtfs-v2",
            osm_version: "osm-v2",
            data_valid_from: "2026-12-25",
            data_valid_until: "2027-01-26",
          },
        },
        3600,
      );
    }

    expect(
      await motisRepository.listProperties(travelFilters(destination)),
    ).toHaveLength(1);
    expect(
      await repository.listProperties(travelFilters(destination)),
    ).toHaveLength(1);
    const versions = await database.db
      .prepare(
        "SELECT provider_key, COUNT(*) AS count FROM travel_estimations GROUP BY provider_key ORDER BY provider_key",
      )
      .all<{ provider_key: string; count: number }>();
    expect(versions.results).toEqual([
      { provider_key: "ban-motis:v2", count: 2 },
      { provider_key: "prim:base_schedule", count: 2 },
    ]);
  });
});
