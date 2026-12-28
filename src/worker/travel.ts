import type {
  GeocodeResult,
  LocationPrecision,
  TravelEstimation,
  TravelMode,
} from "../shared/types";
import {
  travelContextMetadata,
  travelEngineVersions,
  travelRequestedAt,
} from "../shared/travel-context";
import { destinationNameKey } from "../shared/validation";
import {
  asNullableNumber,
  asNullableString,
  asNumber,
  asString,
  hashText,
  now,
} from "./db";
import type { Row } from "./db";
import type { Env } from "./env";
import { CredentialService } from "./credentials";
import { DomainError, RateLimitError, ValidationError } from "./errors";
import type { Repository } from "./repository";
import type { TravelJob } from "../shared/types";
import {
  classifyPrimFailure,
  primDiagnosticHeaders,
  readPrimBodyExcerpt,
  sanitizePrimText,
  sanitizePrimUrl,
} from "./prim-diagnostics";
import type { PrimDiagnostic, PrimFailureCategory } from "./prim-diagnostics";

export type TravelQueueMessage = TravelJob;

export interface TravelResult {
  mode: TravelMode;
  status: "ok" | "unavailable" | "error";
  duration_seconds: number | null;
  distance_m: number | null;
  departure_at: string | null;
  arrival_at: string | null;
  error_message: string | null;
  error_code?: string;
  estimation?: TravelEstimation;
}

export interface MobilityProvider {
  readonly providerKey: string;
  readonly source: string;
  searchAddress(query: string): Promise<GeocodeResult[]>;
  computeMode(
    message: TravelQueueMessage,
    mode: TravelMode,
  ): Promise<TravelResult>;
  selectAddress?(results: GeocodeResult[], selectedId?: string): GeocodeResult;
}

export interface Coordinates {
  locationLatitude: number;
  locationLongitude: number;
  destinationLatitude: number;
  destinationLongitude: number;
}

export function formatPrimDateTime(date: Date): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Paris",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts.map((part) => [part.type, part.value]),
  ) as Record<string, string>;
  return `${values.year}${values.month}${values.day}T${values.hour}${values.minute}${values.second}`;
}

export function primJourneyParameters(
  coordinates: Coordinates,
  requestedAt: Date,
  mode: TravelMode,
): URLSearchParams {
  const parameters = new URLSearchParams({
    from: `${coordinates.locationLongitude};${coordinates.locationLatitude}`,
    to: `${coordinates.destinationLongitude};${coordinates.destinationLatitude}`,
    datetime: formatPrimDateTime(requestedAt),
    datetime_represents: "departure",
    data_freshness: "base_schedule",
    count: "3",
    "first_section_mode[]": "walking",
    "last_section_mode[]": "walking",
  });
  if (mode === "walk") parameters.set("direct_path", "only");
  return parameters;
}

function navitiaDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  return new Date(
    `${year}-${month}-${day}T${hour}:${minute}:${second}Z`,
  ).toISOString();
}

function makePrimDiagnostic(
  env: Env,
  url: string,
  credentialSource: PrimDiagnostic["credential_source"],
  category: PrimFailureCategory,
  status: number | null,
  response: Response | null,
  bodyExcerpt: string | null,
  bodyTruncated: boolean,
): PrimDiagnostic {
  const contentType = response?.headers.get("content-type");
  return {
    timestamp: now(),
    environment: env.ENVIRONMENT,
    method: "GET",
    url: sanitizePrimUrl(url),
    authentication_header: "apikey",
    credential_present: true,
    credential_source: credentialSource,
    category,
    status,
    content_type: contentType ? sanitizePrimText(contentType, 200) : null,
    headers: response ? primDiagnosticHeaders(response.headers) : {},
    body_excerpt: bodyExcerpt,
    body_truncated: bodyTruncated,
  };
}

function logPrimDiagnostic(diagnostic: PrimDiagnostic): void {
  console.error("PRIM diagnostic", JSON.stringify(diagnostic));
}

function primFailure(diagnostic: PrimDiagnostic): DomainError {
  const details = {
    category: diagnostic.category,
    upstream_status: diagnostic.status,
    diagnostic,
  };
  switch (diagnostic.category) {
    case "authentication":
      return new DomainError(
        502,
        "prim_authentication",
        `Authentification PRIM refusée (HTTP ${diagnostic.status})`,
        details,
      );
    case "quota":
      return new DomainError(
        429,
        "prim_quota",
        "Quota PRIM distant atteint",
        details,
      );
    case "filtering":
      return new DomainError(
        502,
        "prim_filtering",
        "Filtrage amont PRIM suspecté ; conserver le Ray ID pour le support",
        details,
      );
    case "unavailable":
      return new DomainError(
        503,
        "prim_unavailable",
        diagnostic.status === null
          ? "Service PRIM indisponible"
          : `Service PRIM indisponible (HTTP ${diagnostic.status})`,
        details,
      );
    case "upstream":
      return new DomainError(
        502,
        "prim_error",
        `PRIM a répondu ${diagnostic.status}`,
        details,
      );
  }
}

export async function getTravelCoordinates(
  env: Env,
  message: TravelQueueMessage,
): Promise<Coordinates | null> {
  const row = await env.DB.prepare(
    `SELECT l.latitude AS location_latitude, l.longitude AS location_longitude,
    d.latitude AS destination_latitude, d.longitude AS destination_longitude
    FROM property_locations l JOIN destinations d ON d.id = ?
    WHERE l.id = ? AND l.status = 'current' AND d.version = ? AND d.active = 1
    AND d.latitude IS NOT NULL AND d.longitude IS NOT NULL`,
  )
    .bind(
      message.destination_id,
      message.location_id,
      message.destination_version,
    )
    .first<Row>();
  if (!row) return null;
  return {
    locationLatitude: asNumber(row.location_latitude),
    locationLongitude: asNumber(row.location_longitude),
    destinationLatitude: asNumber(row.destination_latitude),
    destinationLongitude: asNumber(row.destination_longitude),
  };
}

export class PrimService implements MobilityProvider {
  readonly providerKey = "prim:base_schedule";
  readonly source = "prim";

  constructor(
    private readonly env: Env,
    private readonly repository: Repository,
  ) {}

  private async consumeQuota(): Promise<void> {
    const stub = this.env.RATE_LIMITER.get(
      this.env.RATE_LIMITER.idFromName("global"),
    );
    for (const quota of [
      { key: "prim:second", limit: 5, windowSeconds: 1 },
      { key: "prim:day", limit: 1000, windowSeconds: 86_400 },
    ]) {
      const response = await stub.fetch("https://rate-limit.internal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(quota),
      });
      const result = (await response.json()) as {
        allowed: boolean;
        retryAfter: number;
      };
      if (!result.allowed) throw new RateLimitError("Quota PRIM atteint");
    }
  }

  private async fetchPrim(
    path: string,
    parameters: URLSearchParams,
  ): Promise<unknown> {
    const credential = await new CredentialService(
      this.env.DB,
      this.env,
    ).getPrimApiKeyRecord();
    if (!credential)
      throw new DomainError(
        503,
        "prim_not_configured",
        "PRIM n’est pas configuré",
      );
    await this.consumeQuota();
    const base = this.env.PRIM_BASE_URL.replace(/\/$/, "");
    const url = `${base}/${path.replace(/^\//, "")}?${parameters.toString()}`;
    let response: Response;
    try {
      response = await fetch(url, {
        headers: { Accept: "application/json", apikey: credential.apiKey },
        signal: AbortSignal.timeout(30_000),
      });
    } catch {
      const diagnostic = makePrimDiagnostic(
        this.env,
        url,
        credential.source,
        "unavailable",
        null,
        null,
        null,
        false,
      );
      logPrimDiagnostic(diagnostic);
      throw primFailure(diagnostic);
    }
    if (!response.ok) {
      let excerpt = { text: "", truncated: true };
      try {
        excerpt = await readPrimBodyExcerpt(response);
      } catch {
        void 0;
      }
      const category = classifyPrimFailure(
        response.status,
        response.headers,
        excerpt.text,
      );
      const diagnostic = makePrimDiagnostic(
        this.env,
        url,
        credential.source,
        category,
        response.status,
        response,
        excerpt.text,
        excerpt.truncated,
      );
      logPrimDiagnostic(diagnostic);
      throw primFailure(diagnostic);
    }
    try {
      return (await response.json()) as unknown;
    } catch {
      const diagnostic = makePrimDiagnostic(
        this.env,
        url,
        credential.source,
        "upstream",
        response.status,
        response,
        null,
        false,
      );
      logPrimDiagnostic(diagnostic);
      throw new DomainError(
        502,
        "prim_invalid_response",
        "Réponse PRIM JSON invalide",
        {
          category: "upstream",
          upstream_status: response.status,
          diagnostic,
        },
      );
    }
  }

  async searchAddress(query: string): Promise<GeocodeResult[]> {
    const clean = query.trim().normalize("NFKC");
    if (clean.length < 3 || clean.length > 200)
      throw new ValidationError(
        "Recherche d’adresse de 3 à 200 caractères requise",
      );
    const queryKey = await hashText(
      `${this.providerKey}:${destinationNameKey(clean)}`,
    );
    const cached = await this.repository.getCachedGeocode(queryKey);
    if (cached) return cached;
    const payload = (await this.fetchPrim(
      "places",
      new URLSearchParams({ q: clean, count: "8" }),
    )) as {
      places?: Array<Record<string, unknown>>;
      features?: Array<Record<string, unknown>>;
    };
    const candidates = payload.places ?? payload.features;
    const places = Array.isArray(candidates) ? candidates : [];
    const results = places
      .slice(0, 8)
      .flatMap((place, index): GeocodeResult[] => {
        const embeddedType = asNullableString(place.embedded_type);
        const embedded = embeddedType ? place[embeddedType] : null;
        const entity =
          embedded !== null &&
          typeof embedded === "object" &&
          !Array.isArray(embedded)
            ? (embedded as Record<string, unknown>)
            : place;
        const coordinates = (entity.coord ??
          entity.geometry ??
          place.coord ??
          place.geometry ??
          {}) as Record<string, unknown>;
        const rawCoordinates =
          entity.coordinates ?? coordinates.coordinates ?? place.coordinates;
        const coordinatePair = Array.isArray(rawCoordinates)
          ? rawCoordinates
          : [];
        const latitude = asNullableNumber(
          coordinates.lat ?? coordinates.latitude ?? coordinatePair[1],
        );
        const longitude = asNullableNumber(
          coordinates.lon ??
            coordinates.lng ??
            coordinates.longitude ??
            coordinatePair[0],
        );
        if (
          latitude === null ||
          longitude === null ||
          !Number.isFinite(latitude) ||
          !Number.isFinite(longitude) ||
          Math.abs(latitude) > 90 ||
          Math.abs(longitude) > 180
        )
          return [];
        const precisionValue = asString(
          entity.precision ??
            entity.type ??
            place.precision ??
            place.type ??
            embeddedType,
        ).toLowerCase();
        const precision: LocationPrecision = precisionValue.includes("rooftop")
          ? "rooftop"
          : precisionValue.includes("interpol")
            ? "interpolated"
            : "approximate";
        const label =
          asNullableString(entity.label) ??
          asNullableString(place.label) ??
          asString(entity.name ?? place.name ?? clean);
        const id = asString(entity.id ?? place.id ?? `prim-${index}`);
        return [
          {
            id,
            label,
            latitude,
            longitude,
            precision,
            confidence: asNullableNumber(
              entity.confidence ??
                entity.score ??
                place.confidence ??
                place.score,
            ),
            source_reference: asNullableString(entity.id ?? place.id),
            result_type:
              embeddedType ?? asNullableString(entity.type ?? place.type),
          },
        ];
      });
    if (places.length > 0 && results.length === 0)
      throw new DomainError(
        502,
        "prim_invalid_response",
        "Coordonnée PRIM invalide",
      );
    await this.repository.setCachedGeocode(
      queryKey,
      results,
      Number(this.env.GEOCODE_CACHE_TTL_SECONDS),
    );
    return results;
  }

  private async coordinates(
    message: TravelQueueMessage,
  ): Promise<Coordinates | null> {
    return getTravelCoordinates(this.env, message);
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
    if (mode === "walk" && this.env.PRIM_WALK_VERIFIED !== "true") {
      return {
        ...empty,
        status: "unavailable",
        error_message: "Paramètres PRIM piétons exclusifs non validés",
      };
    }
    const coordinates = await this.coordinates(message);
    if (!coordinates)
      return {
        ...empty,
        status: "unavailable",
        error_message: "Version de localisation ou destination obsolète",
      };
    const pinnedRequestedAt = message.requested_at
      ? new Date(message.requested_at)
      : null;
    const contextualRequestedAt = travelRequestedAt(
      message.context_key,
      new Date(),
    );
    const requestedAt =
      pinnedRequestedAt && Number.isFinite(pinnedRequestedAt.getTime())
        ? pinnedRequestedAt
        : contextualRequestedAt
          ? new Date(contextualRequestedAt)
          : new Date();
    const parameters = primJourneyParameters(coordinates, requestedAt, mode);
    try {
      const payload = (await this.fetchPrim("journeys", parameters)) as {
        journeys?: Array<Record<string, unknown>>;
      };
      const journey = payload.journeys?.[0];
      const duration = asNullableNumber(journey?.duration);
      if (!journey || duration === null || duration <= 0) {
        return {
          ...empty,
          status: "unavailable",
          error_message: "Aucun itinéraire disponible",
        };
      }
      return {
        mode,
        status: "ok",
        duration_seconds: Math.round(duration),
        distance_m: asNullableNumber(journey.distance),
        departure_at: navitiaDate(journey.departure_date),
        arrival_at: navitiaDate(journey.arrival_date),
        error_message: null,
        estimation: {
          provider: "prim",
          schedule_type: "base_schedule",
          requested_at: requestedAt.toISOString(),
          ...travelContextMetadata(message.context_key),
          ...travelEngineVersions(this.env),
          data_valid_from: null,
          data_valid_until: null,
        },
      };
    } catch (error) {
      return {
        ...empty,
        status: "error",
        error_message:
          error instanceof DomainError ? error.message : "Erreur PRIM",
      };
    }
  }
}
