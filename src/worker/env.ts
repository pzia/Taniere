import type { RateLimiter } from "./rate-limiter";
import type { TravelQueueMessage } from "./travel";

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  TRAVEL_QUEUE: Queue<TravelQueueMessage>;
  RATE_LIMITER: DurableObjectNamespace<RateLimiter>;
  AUTH_PASSWORD_HASH?: string;
  PRIM_API_KEY?: string;
  CREDENTIALS_KEK?: string;
  PRIM_BASE_URL: string;
  PRIM_WALK_VERIFIED?: string;
  PRIM_ENGINE_VERSION?: string;
  PRIM_GTFS_VERSION?: string;
  PRIM_OSM_VERSION?: string;
  TRAVEL_PROVIDER?: "prim";
  BAN_BASE_URL?: string;
  GEOPF_NAVIGATION_URL?: string;
  GEOPF_DATA_VERSION?: string;
  MOTIS_BASE_URL?: string;
  MOTIS_API_TOKEN?: string;
  MOTIS_ENGINE_VERSION?: string;
  MOTIS_GTFS_VERSION?: string;
  MOTIS_OSM_VERSION?: string;
  MOTIS_GTFS_VALID_FROM?: string;
  MOTIS_GTFS_VALID_UNTIL?: string;
  MOBILITY_TIMEOUT_MS?: string;
  API_VERSION: string;
  DOCS_VERSION: string;
  ENVIRONMENT: string;
  MAX_ACTIVE_DESTINATIONS: string;
  TRAVEL_CACHE_TTL_SECONDS: string;
  GEOCODE_CACHE_TTL_SECONDS: string;
  LISTING_PHOTO_BLOCKED_DOMAINS?: string;
  DVF_TIMEOUT_MS?: string;
  DVF_EXTRACT_TTL_SECONDS?: string;
}
