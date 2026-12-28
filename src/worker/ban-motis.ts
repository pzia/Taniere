import { z } from "zod";
import type {
  GeocodeResult,
  LocationPrecision,
  TravelMode,
} from "../shared/types";
import { destinationNameKey } from "../shared/validation";
import { hashText } from "./db";
import type { Env } from "./env";
import { DomainError, RateLimitError, ValidationError } from "./errors";
import type { Repository } from "./repository";
import { getTravelCoordinates } from "./travel";
import type {
  MobilityProvider,
  TravelQueueMessage,
  TravelResult,
} from "./travel";

const DEFAULT_BAN_URL = "https://data.geopf.fr/geocodage/search/";
const DEFAULT_NAVIGATION_URL = "https://data.geopf.fr/navigation/itineraire";

const banResponseSchema = z
  .object({
    features: z.array(
      z
        .object({
          geometry: z.object({ coordinates: z.array(z.number()).min(2) }),
          properties: z
            .object({
              label: z.string(),
              score: z.number().finite(),
              id: z.string().optional(),
              banId: z.string().optional(),
              type: z.string().optional(),
            })
            .passthrough(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

const navigationResponseSchema = z
  .object({
    resourceVersion: z.string().min(1),
    distance: z.number().nonnegative().finite(),
    duration: z.number().positive().finite(),
  })
  .passthrough();

const motisLegSchema = z
  .object({
    mode: z.string(),
    realTime: z.boolean().optional(),
  })
  .passthrough();

const motisItinerarySchema = z
  .object({
    duration: z.number().int().positive(),
    startTime: z.string(),
    endTime: z.string(),
    legs: z.array(motisLegSchema),
  })
  .passthrough();

const motisPlanSchema = z
  .object({
    direct: z.array(motisItinerarySchema).optional().default([]),
    itineraries: z.array(motisItinerarySchema).optional().default([]),
  })
  .passthrough();

type MotisItinerary = z.infer<typeof motisItinerarySchema>;
type MobilityUpstream = "ban" | "geoplateforme" | "motis";

export function banMotisProviderKey(env: Env): string {
  return [
    "ban-motis",
    env.MOTIS_ENGINE_VERSION ?? "unversioned",
    env.MOTIS_GTFS_VERSION ?? "unversioned",
    env.MOTIS_OSM_VERSION ?? "unversioned",
    env.GEOPF_DATA_VERSION ?? "unversioned",
  ].join(":");
}

function timeoutMs(env: Env): number {
  const value = Number(env.MOBILITY_TIMEOUT_MS ?? 15_000);
  return Number.isFinite(value)
    ? Math.min(30_000, Math.max(1_000, value))
    : 15_000;
}

function validatedUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DomainError(
      500,
      "mobility_invalid_url",
      "URL de mobilité invalide",
    );
  }
  const loopback = ["127.0.0.1", "localhost", "::1"].includes(url.hostname);
  if (
    url.username ||
    url.password ||
    (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))
  ) {
    throw new DomainError(
      500,
      "mobility_insecure_url",
      "HTTPS est requis hors loopback et les identifiants dans l’URL sont interdits",
    );
  }
  return url;
}

async function consumeLocalQuota(
  env: Env,
  provider: MobilityUpstream,
): Promise<void> {
  const stub = env.RATE_LIMITER.get(env.RATE_LIMITER.idFromName("global"));
  const response = await stub.fetch("https://rate-limit.internal", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      key: `mobility:${provider}:second`,
      limit: provider === "motis" ? 20 : 5,
      windowSeconds: 1,
    }),
  });
  const result = (await response.json()) as { allowed: boolean };
  if (!result.allowed)
    throw new RateLimitError(`Quota local ${provider} atteint`);
}

async function fetchMobilityJson(
  provider: MobilityUpstream,
  url: URL,
  env: Env,
  headers: Record<string, string> = {},
): Promise<unknown> {
  await consumeLocalQuota(env, provider);
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(timeoutMs(env)),
    });
  } catch (error) {
    const timedOut =
      error instanceof Error &&
      ["AbortError", "TimeoutError"].includes(error.name);
    throw new DomainError(
      timedOut ? 504 : 503,
      timedOut ? `${provider}_timeout` : `${provider}_unavailable`,
      timedOut
        ? `Délai ${provider} dépassé`
        : `Service ${provider} indisponible`,
    );
  }
  if (response.status === 429) {
    throw new DomainError(
      429,
      `${provider}_rate_limit`,
      `Quota distant ${provider} atteint`,
    );
  }
  if (response.status === 401 || response.status === 403) {
    throw new DomainError(
      502,
      `${provider}_authentication`,
      `Authentification ${provider} refusée (HTTP ${response.status})`,
    );
  }
  if (!response.ok) {
    throw new DomainError(
      response.status >= 500 ? 503 : 502,
      response.status >= 500
        ? `${provider}_unavailable`
        : `${provider}_upstream`,
      `Réponse ${provider} HTTP ${response.status}`,
    );
  }
  try {
    return await response.json();
  } catch {
    throw new DomainError(
      502,
      `${provider}_invalid_response`,
      `Réponse ${provider} JSON invalide`,
    );
  }
}

function invalidResponse(provider: MobilityUpstream): DomainError {
  return new DomainError(
    502,
    `${provider}_invalid_response`,
    `Structure de réponse ${provider} invalide`,
  );
}

function precisionForBan(type: string | undefined): LocationPrecision {
  const normalized = type?.toLowerCase() ?? "";
  if (normalized.includes("interpol")) return "interpolated";
  if (["housenumber", "address", "rooftop", "parcel"].includes(normalized)) {
    return "rooftop";
  }
  return "approximate";
}

function requiredVersion(value: string | undefined, name: string): string {
  if (!value || value === "unversioned") {
    throw new DomainError(
      503,
      "mobility_data_version_required",
      `Version de données obligatoire non configurée : ${name}`,
    );
  }
  return value;
}

function assertGtfsValidity(env: Env, requestedAt: Date): void {
  const from = requiredVersion(
    env.MOTIS_GTFS_VALID_FROM,
    "MOTIS_GTFS_VALID_FROM",
  );
  const until = requiredVersion(
    env.MOTIS_GTFS_VALID_UNTIL,
    "MOTIS_GTFS_VALID_UNTIL",
  );
  const start = Date.parse(from);
  const end = Date.parse(until);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) {
    throw new DomainError(
      500,
      "mobility_invalid_validity",
      "Période de validité GTFS invalide",
    );
  }
  if (requestedAt.getTime() > end) {
    throw new DomainError(409, "motis_gtfs_expired", "Donnée GTFS expirée");
  }
  if (requestedAt.getTime() < start) {
    throw new DomainError(
      409,
      "motis_gtfs_not_yet_valid",
      "Donnée GTFS pas encore valide",
    );
  }
}

export function selectMotisItinerary(
  itineraries: MotisItinerary[],
): MotisItinerary | null {
  const scheduled = itineraries.filter(
    (itinerary) =>
      itinerary.legs.some((leg) => leg.mode !== "WALK") &&
      itinerary.legs.every((leg) => leg.realTime !== true),
  );
  return (
    [...scheduled].sort(
      (left, right) =>
        left.duration - right.duration ||
        left.startTime.localeCompare(right.startTime),
    )[0] ?? null
  );
}

export function selectBanAddress(
  results: GeocodeResult[],
  selectedId?: string,
): GeocodeResult {
  if (selectedId) {
    const selected = results.find(
      (result) =>
        result.id === selectedId || result.source_reference === selectedId,
    );
    if (!selected) throw new ValidationError("Candidat BAN inconnu");
    return selected;
  }
  const first = results[0];
  if (!first) {
    throw new ValidationError(
      "BAN n’a retourné aucune coordonnée pour cette adresse",
    );
  }
  const second = results[1];
  const score = first.confidence ?? 0;
  const closeScores =
    second !== undefined && score - (second.confidence ?? 0) < 0.05;
  if (score < 0.5 || closeScores) {
    throw new DomainError(
      409,
      "ambiguous_address",
      "Adresse BAN ambiguë : choisir un candidat ou corriger les coordonnées",
      { candidates: results },
    );
  }
  return first;
}

export class BanMotisService implements MobilityProvider {
  readonly providerKey: string;
  readonly source = "ban";

  constructor(
    private readonly env: Env,
    private readonly repository: Repository,
    private readonly clock: () => Date = () => new Date(),
  ) {
    this.providerKey = banMotisProviderKey(env);
  }

  async searchAddress(query: string): Promise<GeocodeResult[]> {
    const clean = query.trim().normalize("NFKC");
    if (clean.length < 3 || clean.length > 200) {
      throw new ValidationError(
        "Recherche d’adresse de 3 à 200 caractères requise",
      );
    }
    const queryKey = await hashText(
      `${this.providerKey}:${destinationNameKey(clean)}`,
    );
    const cached = await this.repository.getCachedGeocode(queryKey);
    if (cached) return cached;
    const url = validatedUrl(this.env.BAN_BASE_URL ?? DEFAULT_BAN_URL);
    url.searchParams.set("q", clean);
    url.searchParams.set("limit", "8");
    const parsed = banResponseSchema.safeParse(
      await fetchMobilityJson("ban", url, this.env),
    );
    if (!parsed.success) throw invalidResponse("ban");
    const results = parsed.data.features.slice(0, 8).map((feature, index) => {
      const longitude = feature.geometry.coordinates[0]!;
      const latitude = feature.geometry.coordinates[1]!;
      const id =
        feature.properties.banId ?? feature.properties.id ?? `ban-${index}`;
      return {
        id,
        label: feature.properties.label,
        latitude,
        longitude,
        precision: precisionForBan(feature.properties.type),
        confidence: feature.properties.score,
        source_reference: id,
        result_type: feature.properties.type ?? null,
      };
    });
    await this.repository.setCachedGeocode(
      queryKey,
      results,
      Number(this.env.GEOCODE_CACHE_TTL_SECONDS),
    );
    return results;
  }

  selectAddress(results: GeocodeResult[], selectedId?: string): GeocodeResult {
    return selectBanAddress(results, selectedId);
  }

  async computeMode(
    message: TravelQueueMessage,
    mode: TravelMode,
  ): Promise<TravelResult> {
    const empty = {
      mode,
      duration_seconds: null,
      distance_m: null,
      departure_at: null,
      arrival_at: null,
    } as const;
    const coordinates = await getTravelCoordinates(this.env, message);
    if (!coordinates) {
      return {
        ...empty,
        status: "unavailable",
        error_message: "Version de localisation ou destination obsolète",
        error_code: "stale_version",
      };
    }
    const requestedAt = this.clock();
    try {
      return mode === "walk"
        ? await this.computeWalk(coordinates, requestedAt)
        : await this.computeTransit(coordinates, requestedAt);
    } catch (error) {
      return {
        ...empty,
        status: "error",
        error_message:
          error instanceof DomainError ? error.message : "Erreur de mobilité",
        error_code:
          error instanceof DomainError ? error.code : "mobility_error",
      };
    }
  }

  private async computeWalk(
    coordinates: NonNullable<Awaited<ReturnType<typeof getTravelCoordinates>>>,
    requestedAt: Date,
  ): Promise<TravelResult> {
    const expectedVersion = requiredVersion(
      this.env.GEOPF_DATA_VERSION,
      "GEOPF_DATA_VERSION",
    );
    const url = validatedUrl(
      this.env.GEOPF_NAVIGATION_URL ?? DEFAULT_NAVIGATION_URL,
    );
    for (const [key, value] of Object.entries({
      resource: "bdtopo-osrm",
      start: `${coordinates.locationLongitude},${coordinates.locationLatitude}`,
      end: `${coordinates.destinationLongitude},${coordinates.destinationLatitude}`,
      profile: "pedestrian",
      optimization: "fastest",
      getSteps: "false",
      getBbox: "false",
      distanceUnit: "meter",
      timeUnit: "second",
      crs: "EPSG:4326",
      returnGeometry: "false",
    })) {
      url.searchParams.set(key, value);
    }
    const parsed = navigationResponseSchema.safeParse(
      await fetchMobilityJson("geoplateforme", url, this.env),
    );
    if (!parsed.success) throw invalidResponse("geoplateforme");
    if (parsed.data.resourceVersion !== expectedVersion) {
      throw new DomainError(
        409,
        "geoplateforme_version_mismatch",
        "La version des données piétonnes a changé ; mettre à jour la configuration",
      );
    }
    const duration = Math.round(parsed.data.duration);
    return {
      mode: "walk",
      status: "ok",
      duration_seconds: duration,
      distance_m: Math.round(parsed.data.distance),
      departure_at: requestedAt.toISOString(),
      arrival_at: new Date(
        requestedAt.getTime() + duration * 1000,
      ).toISOString(),
      error_message: null,
      estimation: {
        provider: "geoplateforme",
        schedule_type: "theoretical",
        requested_at: requestedAt.toISOString(),
        engine_version: parsed.data.resourceVersion,
        gtfs_version: null,
        osm_version: null,
        data_valid_from: null,
        data_valid_until: null,
      },
    };
  }

  private async computeTransit(
    coordinates: NonNullable<Awaited<ReturnType<typeof getTravelCoordinates>>>,
    requestedAt: Date,
  ): Promise<TravelResult> {
    const engineVersion = requiredVersion(
      this.env.MOTIS_ENGINE_VERSION,
      "MOTIS_ENGINE_VERSION",
    );
    const gtfsVersion = requiredVersion(
      this.env.MOTIS_GTFS_VERSION,
      "MOTIS_GTFS_VERSION",
    );
    const osmVersion = requiredVersion(
      this.env.MOTIS_OSM_VERSION,
      "MOTIS_OSM_VERSION",
    );
    assertGtfsValidity(this.env, requestedAt);
    if (!this.env.MOTIS_BASE_URL || !this.env.MOTIS_API_TOKEN) {
      throw new DomainError(
        503,
        "motis_not_configured",
        "MOTIS n’est pas configuré",
      );
    }
    const url = validatedUrl(
      `${this.env.MOTIS_BASE_URL.replace(/\/$/, "")}/api/v6/plan`,
    );
    for (const [key, value] of Object.entries({
      fromPlace: `${coordinates.locationLatitude},${coordinates.locationLongitude}`,
      toPlace: `${coordinates.destinationLatitude},${coordinates.destinationLongitude}`,
      time: requestedAt.toISOString(),
      transitModes: "TRANSIT",
      directModes: "",
      preTransitModes: "WALK",
      postTransitModes: "WALK",
      numItineraries: "3",
      maxItineraries: "5",
      timetableView: "false",
      arriveBy: "false",
      searchWindow: "900",
    })) {
      url.searchParams.set(key, value);
    }
    const parsed = motisPlanSchema.safeParse(
      await fetchMobilityJson("motis", url, this.env, {
        Authorization: `Bearer ${this.env.MOTIS_API_TOKEN}`,
      }),
    );
    if (!parsed.success) throw invalidResponse("motis");
    const itinerary = selectMotisItinerary(parsed.data.itineraries);
    if (!itinerary) {
      return {
        mode: "transit",
        status: "unavailable",
        duration_seconds: null,
        distance_m: null,
        departure_at: null,
        arrival_at: null,
        error_message: "Aucun itinéraire théorique disponible",
        error_code: "no_route",
      };
    }
    return {
      mode: "transit",
      status: "ok",
      duration_seconds: itinerary.duration,
      distance_m: null,
      departure_at: itinerary.startTime,
      arrival_at: itinerary.endTime,
      error_message: null,
      estimation: {
        provider: "motis",
        schedule_type: "theoretical",
        requested_at: requestedAt.toISOString(),
        engine_version: engineVersion,
        gtfs_version: gtfsVersion,
        osm_version: osmVersion,
        data_valid_from: this.env.MOTIS_GTFS_VALID_FROM ?? null,
        data_valid_until: this.env.MOTIS_GTFS_VALID_UNTIL ?? null,
      },
    };
  }
}
