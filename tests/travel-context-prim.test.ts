import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  BUSINESSDAY_RULE_VERSION,
  DEFAULT_TRAVEL_CONTEXT,
  FRENCH_HOLIDAY_CALENDAR_VERSION,
  TRAVEL_TIME_ZONE,
  travelEngineVersions,
  travelRequestedAt,
} from "../src/shared/travel-context";
import type {
  Destination,
  PropertyFilters,
  PropertyLocation,
  TravelEstimation,
  TravelMode,
} from "../src/shared/types";
import {
  destinationInputSchema,
  propertyCreateSchema,
  userLocationSchema,
} from "../src/shared/validation";
import { isoFromNow, now } from "../src/worker/db";
import type { Env } from "../src/worker/env";
import { Repository } from "../src/worker/repository";
import { PrimService } from "../src/worker/travel";
import { createTestDatabase, testEnv } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let env: Env;
let repository: Repository;

beforeEach(async () => {
  database = await createTestDatabase();
  env = testEnv(database.db);
  repository = new Repository(
    database.db,
    undefined,
    "prim:base_schedule",
    travelEngineVersions(env),
  );
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await database?.dispose();
});

async function createFixture(clearJobs = true): Promise<{
  location: PropertyLocation;
  destination: Destination;
}> {
  const property = await repository.createProperty(
    propertyCreateSchema.parse({
      status_code: "to_visit",
      address_label: "10 rue du Contexte, Paris",
      price_eur: 800_000,
      surface_m2: 65,
      bedrooms: null,
      bedrooms_status: "unknown",
    }),
    "user",
  );
  const withLocation = await repository.addLocation(
    property.id,
    userLocationSchema.parse({
      version: property.version,
      normalized_address: "10 rue du Contexte, Paris",
      latitude: 48.85,
      longitude: 2.35,
      uncertainty_radius_m: 200,
      precision: "approximate",
      source: "test",
      reason: "Test du contexte temporel",
    }),
    "user",
  );
  const destination = await repository.createDestination(
    destinationInputSchema.parse({
      name: "Travail contexte",
      address_label: "1 place de Test, Paris",
      latitude: 48.86,
      longitude: 2.36,
    }),
    10,
  );
  if (clearJobs) await database.db.prepare("DELETE FROM travel_jobs").run();
  return { location: withLocation.location!, destination };
}

function filters(): PropertyFilters {
  return {
    candidates_only: true,
    destination_limits: [],
    travel_context: DEFAULT_TRAVEL_CONTEXT,
    sort: "updated_desc",
  };
}

function estimation(
  requestedAt: string,
  overrides: Partial<TravelEstimation> = {},
): TravelEstimation {
  return {
    provider: "prim",
    schedule_type: "base_schedule",
    requested_at: requestedAt,
    time_zone: TRAVEL_TIME_ZONE,
    calendar_version: FRENCH_HOLIDAY_CALENDAR_VERSION,
    rule_version: BUSINESSDAY_RULE_VERSION,
    engine_version: null,
    gtfs_version: null,
    osm_version: null,
    data_valid_from: null,
    data_valid_until: null,
    ...overrides,
  };
}

async function putEstimation(
  location: PropertyLocation,
  destination: Destination,
  mode: TravelMode,
  duration: number,
  contextKey: string,
  value: TravelEstimation,
): Promise<void> {
  await database.db
    .prepare(
      `INSERT INTO travel_estimations (
        id, location_id, destination_id, destination_version, mode, context_key,
        provider_key, duration_seconds, distance_m, status, estimation_json, fetched_at, expires_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'prim:base_schedule', ?, 1000, 'ok', ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      location.id,
      destination.id,
      destination.version,
      mode,
      contextKey,
      duration,
      JSON.stringify(value),
      now(),
      isoFromNow(3600),
    )
    .run();
}

describe("contexte temporel PRIM et cache", () => {
  it("ne crée aucune tâche lors des écritures ou des lectures", async () => {
    const { location } = await createFixture(false);
    expect(await repository.listTravelJobs()).toHaveLength(0);
    await repository.getProperty(location.property_id);
    await repository.listProperties(filters());
    expect(await repository.listTravelJobs()).toHaveLength(0);
  });

  it("utilise la date de la tâche et les versions configurées dans l’appel PRIM", async () => {
    const { location, destination } = await createFixture();
    const jobs = await repository.recomputeTravel(DEFAULT_TRAVEL_CONTEXT);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]).toMatchObject({
      location_id: location.id,
      destination_id: destination.id,
      context_key: DEFAULT_TRAVEL_CONTEXT,
      requested_at: expect.any(String),
    });

    env.PRIM_ENGINE_VERSION = "engine-v1";
    env.PRIM_GTFS_VERSION = "gtfs-v1";
    const message = {
      ...jobs[0]!,
      requested_at: "2027-01-05T07:00:00.000Z",
    };
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain("datetime=20270105T080000");
      return Response.json({
        journeys: [
          {
            duration: 1800,
            distance: 1000,
            departure_date: "20270105T080000",
            arrival_date: "20270105T083000",
          },
        ],
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await new PrimService(env, repository).computeMode(
      message,
      "transit",
    );
    expect(result).toMatchObject({
      status: "ok",
      duration_seconds: 1800,
      estimation: {
        requested_at: "2027-01-05T07:00:00.000Z",
        time_zone: TRAVEL_TIME_ZONE,
        calendar_version: FRENCH_HOLIDAY_CALENDAR_VERSION,
        rule_version: BUSINESSDAY_RULE_VERSION,
        engine_version: "engine-v1",
        gtfs_version: "gtfs-v1",
        osm_version: null,
      },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("ne réutilise ni l’ancien contexte ni une version différente", async () => {
    const { location, destination } = await createFixture();
    const requestedAt = travelRequestedAt(DEFAULT_TRAVEL_CONTEXT, new Date())!;
    await putEstimation(
      location,
      destination,
      "walk",
      3600,
      "default",
      estimation(requestedAt),
    );
    await putEstimation(
      location,
      destination,
      "transit",
      1800,
      DEFAULT_TRAVEL_CONTEXT,
      estimation(requestedAt, { engine_version: "ancien-moteur" }),
    );

    const jobs = await repository.recomputeTravel(DEFAULT_TRAVEL_CONTEXT);
    expect(jobs).toHaveLength(1);
    const job = { ...jobs[0]!, requested_at: requestedAt };
    const before = await repository.listProperties(filters());
    expect(before[0]?.travel[0]?.duration_seconds ?? null).toBeNull();
    expect(await repository.listTravelJobs()).toHaveLength(1);

    for (const [mode, duration] of [
      ["walk", 600],
      ["transit", 900],
    ] as const) {
      await repository.recordTravelResult(
        job,
        {
          mode,
          status: "ok",
          duration_seconds: duration,
          distance_m: 1000,
          departure_at: null,
          arrival_at: null,
          error_message: null,
          estimation: estimation(requestedAt),
        },
        3600,
      );
    }

    expect(await repository.getValidTravelResult(job, "walk")).toMatchObject({
      status: "ok",
      duration_seconds: 600,
    });
    const after = await repository.listProperties(filters());
    expect(after[0]?.travel[0]).toMatchObject({
      context_key: DEFAULT_TRAVEL_CONTEXT,
      duration_seconds: 600,
      best_mode: "walk",
      partial: false,
    });
    expect(
      await repository.recomputeTravel(DEFAULT_TRAVEL_CONTEXT),
    ).toHaveLength(1);
  });
});
