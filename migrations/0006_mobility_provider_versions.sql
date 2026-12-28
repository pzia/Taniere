ALTER TABLE travel_jobs ADD COLUMN provider_key TEXT NOT NULL DEFAULT 'prim:base_schedule';

CREATE TABLE travel_estimations (
  id TEXT PRIMARY KEY,
  location_id TEXT NOT NULL REFERENCES property_locations(id),
  destination_id TEXT NOT NULL REFERENCES destinations(id),
  destination_version INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('walk', 'transit')),
  context_key TEXT NOT NULL,
  provider_key TEXT NOT NULL DEFAULT 'prim:base_schedule',
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds > 0),
  distance_m INTEGER CHECK (distance_m IS NULL OR distance_m >= 0),
  departure_at TEXT,
  arrival_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('ok', 'unavailable', 'error')),
  error_message TEXT CHECK (error_message IS NULL OR length(error_message) <= 1000),
  error_code TEXT,
  estimation_json TEXT,
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE (location_id, destination_id, destination_version, mode, context_key, provider_key)
);

INSERT INTO travel_estimations (
  id, location_id, destination_id, destination_version, mode, context_key, provider_key,
  duration_seconds, distance_m, departure_at, arrival_at, status, error_message,
  error_code, estimation_json, fetched_at, expires_at
)
SELECT
  id, location_id, destination_id, destination_version, mode, context_key, 'prim:base_schedule',
  duration_seconds, distance_m, departure_at, arrival_at, status, error_message,
  NULL, NULL, fetched_at, expires_at
FROM travel_times;

CREATE TABLE travel_estimation_aggregates (
  location_id TEXT NOT NULL REFERENCES property_locations(id),
  destination_id TEXT NOT NULL REFERENCES destinations(id),
  destination_version INTEGER NOT NULL,
  context_key TEXT NOT NULL,
  provider_key TEXT NOT NULL DEFAULT 'prim:base_schedule',
  best_mode TEXT CHECK (best_mode IS NULL OR best_mode IN ('walk', 'transit')),
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds > 0),
  distance_m INTEGER CHECK (distance_m IS NULL OR distance_m >= 0),
  partial INTEGER NOT NULL DEFAULT 0 CHECK (partial IN (0, 1)),
  uncertainty_radius_m INTEGER,
  approximate INTEGER NOT NULL DEFAULT 0 CHECK (approximate IN (0, 1)),
  threshold_seconds INTEGER CHECK (threshold_seconds IS NULL OR threshold_seconds BETWEEN 60 AND 86400),
  threshold_passed INTEGER CHECK (threshold_passed IS NULL OR threshold_passed IN (0, 1)),
  estimation_json TEXT,
  calculated_at TEXT NOT NULL,
  PRIMARY KEY (location_id, destination_id, destination_version, context_key, provider_key)
);

INSERT INTO travel_estimation_aggregates (
  location_id, destination_id, destination_version, context_key, provider_key,
  best_mode, duration_seconds, distance_m, partial, uncertainty_radius_m, approximate,
  threshold_seconds, threshold_passed, estimation_json, calculated_at
)
SELECT
  location_id, destination_id, destination_version, context_key, 'prim:base_schedule',
  best_mode, duration_seconds, distance_m, partial, uncertainty_radius_m, approximate,
  threshold_seconds, threshold_passed, NULL, calculated_at
FROM travel_aggregates;

CREATE INDEX travel_estimations_lookup_idx ON travel_estimations(
  location_id, destination_id, destination_version, context_key, provider_key, expires_at
);
CREATE INDEX travel_jobs_provider_lookup_idx ON travel_jobs(
  provider_key, status, created_at
);
