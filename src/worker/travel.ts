import type {
  GeocodeResult,
  LocationPrecision,
  TravelMode,
} from "../shared/types";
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
}

interface Coordinates {
  locationLatitude: number;
  locationLongitude: number;
  destinationLatitude: number;
  destinationLongitude: number;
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

export class PrimService {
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
        signal: AbortSignal.timeout(10_000),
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
    const queryKey = await hashText(destinationNameKey(clean));
    const cached = await this.repository.getCachedGeocode(queryKey);
    if (cached) return cached;
    const payload = (await this.fetchPrim(
      "places",
      new URLSearchParams({ q: clean, count: "8" }),
    )) as {
      places?: Array<Record<string, unknown>>;
      features?: Array<Record<string, unknown>>;
    };
    const places = payload.places ?? payload.features ?? [];
    const results = places.slice(0, 8).map((place, index): GeocodeResult => {
      const coordinates = (place.coord ?? place.geometry ?? {}) as Record<
        string,
        unknown
      >;
      const rawCoordinates = (place.coordinates ??
        coordinates.coordinates ??
        []) as unknown[];
      const latitude = asNullableNumber(
        coordinates.lat ?? coordinates.latitude ?? rawCoordinates[1],
      );
      const longitude = asNullableNumber(
        coordinates.lon ??
          coordinates.lng ??
          coordinates.longitude ??
          rawCoordinates[0],
      );
      if (latitude === null || longitude === null)
        throw new DomainError(
          502,
          "prim_invalid_response",
          "Coordonnée PRIM invalide",
        );
      const precisionValue = asString(
        place.precision ?? place.type,
      ).toLowerCase();
      const precision: LocationPrecision = precisionValue.includes("rooftop")
        ? "rooftop"
        : precisionValue.includes("interpol")
          ? "interpolated"
          : "approximate";
      const label =
        asNullableString(place.label) ?? asString(place.name ?? clean);
      return {
        id: asString(place.id ?? `prim-${index}`),
        label,
        latitude,
        longitude,
        precision,
        confidence: asNullableNumber(place.confidence ?? place.score),
        source_reference: asNullableString(place.id),
      };
    });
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
    const row = await this.env.DB.prepare(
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
    const parameters = new URLSearchParams({
      from: `${coordinates.locationLongitude};${coordinates.locationLatitude}`,
      to: `${coordinates.destinationLongitude};${coordinates.destinationLatitude}`,
      datetime: new Date().toISOString(),
      datetime_represents: "departure",
      data_freshness: "base_schedule",
      count: "1",
    });
    if (mode === "walk") {
      parameters.set("direct_path", "only");
      parameters.set("first_section_mode", "walking");
      parameters.set("last_section_mode", "walking");
    }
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

export async function consumeTravelMessage(
  message: TravelQueueMessage,
  env: Env,
  repository: Repository,
): Promise<void> {
  const running = await repository.markTravelJobRunning(message.id);
  if (!running) return;
  const service = new PrimService(env, repository);
  const results: TravelResult[] = [];
  for (const mode of ["walk", "transit"] as TravelMode[]) {
    const cached = await repository.getValidTravelResult(running, mode);
    if (cached) {
      results.push(cached);
      continue;
    }
    const result = await service.computeMode(
      { ...running, status: "running", attempts: running.attempts + 1 },
      mode,
    );
    results.push(result);
    await repository.recordTravelResult(
      running,
      result,
      Number(env.TRAVEL_CACHE_TTL_SECONDS),
    );
  }
  const failed = results.every((result) => result.status === "error");
  const errors = results
    .map((result) => result.error_message)
    .filter(Boolean)
    .join(" ; ")
    .slice(0, 1000);
  await env.DB.prepare(
    "UPDATE travel_jobs SET status = ?, last_error = ?, updated_at = ? WHERE id = ?",
  )
    .bind(failed ? "failed" : "done", errors || null, now(), message.id)
    .run();
}
