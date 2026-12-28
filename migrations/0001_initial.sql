PRAGMA foreign_keys = ON;

CREATE TABLE statuses (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  color TEXT NOT NULL CHECK (length(color) = 7 AND substr(color, 1, 1) = '#'),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_candidate INTEGER NOT NULL CHECK (is_candidate IN (0, 1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE properties (
  numeric_id INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  status_code TEXT NOT NULL REFERENCES statuses(code),
  address_label TEXT NOT NULL CHECK (length(address_label) BETWEEN 1 AND 500),
  price_eur INTEGER NOT NULL CHECK (price_eur > 0),
  surface_m2 REAL NOT NULL CHECK (surface_m2 > 0),
  bedrooms INTEGER CHECK (bedrooms IS NULL OR bedrooms >= 0),
  bedrooms_status TEXT NOT NULL DEFAULT 'unknown' CHECK (bedrooms_status IN ('confirmed', 'approximate', 'disputed', 'unknown')),
  service_rooms INTEGER CHECK (service_rooms IS NULL OR service_rooms >= 0),
  convertible_rooms INTEGER CHECK (convertible_rooms IS NULL OR convertible_rooms >= 0),
  living_room_m2 REAL CHECK (living_room_m2 IS NULL OR living_room_m2 > 0),
  ceiling_height_m REAL CHECK (ceiling_height_m IS NULL OR ceiling_height_m > 0),
  building_year INTEGER CHECK (building_year IS NULL OR building_year BETWEEN 1000 AND 3000),
  description TEXT CHECK (description IS NULL OR length(description) <= 20000),
  user_notes TEXT NOT NULL DEFAULT '' CHECK (length(user_notes) <= 10000),
  agent_notes TEXT NOT NULL DEFAULT '' CHECK (length(agent_notes) <= 10000),
  agent_notes_last_writer TEXT NOT NULL DEFAULT 'user' CHECK (agent_notes_last_writer IN ('user', 'agent')),
  merged_into_property_id TEXT REFERENCES properties(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (merged_into_property_id IS NULL OR merged_into_property_id <> id),
  CHECK (
    (bedrooms_status = 'unknown' AND bedrooms IS NULL)
    OR (bedrooms_status IN ('confirmed', 'approximate') AND bedrooms IS NOT NULL)
    OR bedrooms_status = 'disputed'
  )
);

CREATE INDEX properties_status_idx ON properties(status_code);
CREATE INDEX properties_updated_idx ON properties(updated_at DESC);

CREATE TABLE property_locations (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id),
  normalized_address TEXT NOT NULL CHECK (length(normalized_address) BETWEEN 1 AND 500),
  latitude REAL NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude REAL NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  uncertainty_radius_m INTEGER CHECK (uncertainty_radius_m IS NULL OR uncertainty_radius_m >= 0),
  precision TEXT NOT NULL CHECK (precision IN ('approximate', 'interpolated', 'rooftop', 'manual')),
  source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 80),
  source_reference TEXT,
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 1000),
  status TEXT NOT NULL CHECK (status IN ('proposed', 'current', 'historical', 'rejected')),
  reported_confidence REAL CHECK (reported_confidence IS NULL OR reported_confidence BETWEEN 0 AND 1),
  validated_confidence REAL CHECK (validated_confidence IS NULL OR validated_confidence BETWEEN 0 AND 1),
  verified_by_user INTEGER NOT NULL DEFAULT 0 CHECK (verified_by_user IN (0, 1)),
  author TEXT NOT NULL CHECK (author IN ('user', 'agent')),
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  review_note TEXT,
  CHECK (status <> 'current' OR uncertainty_radius_m IS NOT NULL),
  CHECK (uncertainty_radius_m <> 0 OR verified_by_user = 1)
);

CREATE UNIQUE INDEX property_one_current_location_idx
  ON property_locations(property_id) WHERE status = 'current';
CREATE INDEX property_locations_property_idx ON property_locations(property_id, created_at DESC);

CREATE TABLE metadata_definitions (
  key TEXT PRIMARY KEY,
  value_type TEXT NOT NULL CHECK (value_type IN ('text', 'number', 'boolean', 'date', 'enum')),
  unit TEXT CHECK (unit IS NULL OR length(unit) <= 40),
  filterable INTEGER NOT NULL DEFAULT 0 CHECK (filterable IN (0, 1)),
  state TEXT NOT NULL CHECK (state IN ('proposed', 'active', 'rejected')),
  enum_values_json TEXT CHECK (enum_values_json IS NULL OR json_valid(enum_values_json)),
  author TEXT NOT NULL CHECK (author IN ('user', 'agent')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE property_metadata (
  property_id TEXT NOT NULL REFERENCES properties(id),
  definition_key TEXT NOT NULL REFERENCES metadata_definitions(key),
  value_json TEXT NOT NULL CHECK (json_valid(value_json)),
  source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 80),
  confidence REAL CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (property_id, definition_key)
);

CREATE TABLE property_urls (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id),
  url TEXT NOT NULL CHECK (url GLOB 'https://*' OR url GLOB 'http://*'),
  position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 1000),
  created_at TEXT NOT NULL,
  last_verified_at TEXT,
  link_status TEXT NOT NULL DEFAULT 'unknown' CHECK (link_status IN ('unknown', 'active', 'broken', 'expired', 'redirected')),
  availability TEXT NOT NULL DEFAULT 'unknown' CHECK (availability IN ('unknown', 'available', 'unavailable', 'archived')),
  UNIQUE (property_id, position),
  UNIQUE (property_id, url)
);

CREATE TABLE listing_observations (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id),
  url_id TEXT NOT NULL REFERENCES property_urls(id),
  observed_at TEXT NOT NULL,
  price_eur INTEGER CHECK (price_eur IS NULL OR price_eur > 0),
  surface_m2 REAL CHECK (surface_m2 IS NULL OR surface_m2 > 0),
  bedrooms INTEGER CHECK (bedrooms IS NULL OR bedrooms >= 0),
  bedrooms_status TEXT NOT NULL DEFAULT 'unknown' CHECK (bedrooms_status IN ('confirmed', 'approximate', 'disputed', 'unknown')),
  service_rooms INTEGER CHECK (service_rooms IS NULL OR service_rooms >= 0),
  convertible_rooms INTEGER CHECK (convertible_rooms IS NULL OR convertible_rooms >= 0),
  living_room_m2 REAL CHECK (living_room_m2 IS NULL OR living_room_m2 > 0),
  source TEXT NOT NULL CHECK (length(source) BETWEEN 1 AND 80),
  source_reference TEXT,
  confidence REAL CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
  author TEXT NOT NULL CHECK (author IN ('user', 'agent')),
  created_at TEXT NOT NULL,
  CHECK (
    price_eur IS NOT NULL OR surface_m2 IS NOT NULL OR bedrooms IS NOT NULL
    OR service_rooms IS NOT NULL OR convertible_rooms IS NOT NULL OR living_room_m2 IS NOT NULL
  ),
  CHECK (
    (bedrooms_status = 'unknown' AND bedrooms IS NULL)
    OR (bedrooms_status IN ('confirmed', 'approximate') AND bedrooms IS NOT NULL)
    OR bedrooms_status = 'disputed'
  )
);

CREATE INDEX listing_observations_property_idx ON listing_observations(property_id, observed_at DESC);
CREATE INDEX listing_observations_url_idx ON listing_observations(url_id, observed_at DESC);

CREATE TABLE property_merge_proposals (
  id TEXT PRIMARY KEY,
  source_property_id TEXT NOT NULL REFERENCES properties(id),
  target_property_id TEXT NOT NULL REFERENCES properties(id),
  source_version INTEGER NOT NULL CHECK (source_version > 0),
  target_version INTEGER NOT NULL CHECK (target_version > 0),
  reason TEXT NOT NULL CHECK (length(reason) BETWEEN 1 AND 2000),
  status TEXT NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'accepted', 'rejected')),
  proposed_by TEXT NOT NULL CHECK (proposed_by IN ('user', 'agent')),
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  review_note TEXT,
  CHECK (source_property_id <> target_property_id)
);

CREATE UNIQUE INDEX merge_one_pending_source_target_idx ON property_merge_proposals(source_property_id, target_property_id)
  WHERE status = 'proposed';
CREATE UNIQUE INDEX merge_one_pending_target_source_idx ON property_merge_proposals(target_property_id, source_property_id)
  WHERE status = 'proposed';
CREATE INDEX merge_proposals_source_idx ON property_merge_proposals(source_property_id, created_at DESC);
CREATE INDEX merge_proposals_target_idx ON property_merge_proposals(target_property_id, created_at DESC);

CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 10000),
  origin TEXT NOT NULL CHECK (origin IN ('user', 'agent')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE destinations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  name_key TEXT NOT NULL UNIQUE,
  address_label TEXT NOT NULL CHECK (length(address_label) BETWEEN 1 AND 500),
  latitude REAL CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  longitude REAL CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK ((latitude IS NULL AND longitude IS NULL) OR (latitude IS NOT NULL AND longitude IS NOT NULL))
);

CREATE TABLE saved_filters (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  criteria_json TEXT NOT NULL CHECK (json_valid(criteria_json)),
  candidates_only INTEGER NOT NULL DEFAULT 1 CHECK (candidates_only IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE saved_filter_destinations (
  filter_id TEXT NOT NULL REFERENCES saved_filters(id),
  destination_id TEXT NOT NULL REFERENCES destinations(id),
  max_seconds INTEGER NOT NULL CHECK (max_seconds BETWEEN 60 AND 86400),
  position INTEGER NOT NULL CHECK (position >= 0),
  PRIMARY KEY (filter_id, destination_id),
  UNIQUE (filter_id, position)
);

CREATE TABLE travel_times (
  id TEXT PRIMARY KEY,
  location_id TEXT NOT NULL REFERENCES property_locations(id),
  destination_id TEXT NOT NULL REFERENCES destinations(id),
  destination_version INTEGER NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('walk', 'transit')),
  context_key TEXT NOT NULL,
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds > 0),
  distance_m INTEGER CHECK (distance_m IS NULL OR distance_m >= 0),
  departure_at TEXT,
  arrival_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('ok', 'unavailable', 'error')),
  error_message TEXT CHECK (error_message IS NULL OR length(error_message) <= 1000),
  fetched_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  UNIQUE (location_id, destination_id, destination_version, mode, context_key)
);

CREATE INDEX travel_times_lookup_idx ON travel_times(
  location_id, destination_id, destination_version, context_key, expires_at
);

CREATE TABLE travel_aggregates (
  location_id TEXT NOT NULL REFERENCES property_locations(id),
  destination_id TEXT NOT NULL REFERENCES destinations(id),
  destination_version INTEGER NOT NULL,
  context_key TEXT NOT NULL,
  best_mode TEXT CHECK (best_mode IS NULL OR best_mode IN ('walk', 'transit')),
  duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds > 0),
  distance_m INTEGER CHECK (distance_m IS NULL OR distance_m >= 0),
  partial INTEGER NOT NULL DEFAULT 0 CHECK (partial IN (0, 1)),
  uncertainty_radius_m INTEGER,
  approximate INTEGER NOT NULL DEFAULT 0 CHECK (approximate IN (0, 1)),
  threshold_seconds INTEGER CHECK (threshold_seconds IS NULL OR threshold_seconds BETWEEN 60 AND 86400),
  threshold_passed INTEGER CHECK (threshold_passed IN (0, 1)),
  calculated_at TEXT NOT NULL,
  PRIMARY KEY (location_id, destination_id, destination_version, context_key)
);

CREATE TABLE geocode_cache (
  query_key TEXT PRIMARY KEY,
  response_json TEXT NOT NULL CHECK (json_valid(response_json)),
  expires_at TEXT NOT NULL
);

CREATE TABLE property_list_cache (
  cache_key TEXT PRIMARY KEY,
  response_json TEXT NOT NULL CHECK (json_valid(response_json)),
  data_version INTEGER NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE travel_jobs (
  id TEXT PRIMARY KEY,
  location_id TEXT NOT NULL REFERENCES property_locations(id),
  destination_id TEXT NOT NULL REFERENCES destinations(id),
  destination_version INTEGER NOT NULL,
  context_key TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'running', 'done', 'failed')),
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error TEXT CHECK (last_error IS NULL OR length(last_error) <= 1000),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  sent_at TEXT
);

CREATE INDEX travel_jobs_status_idx ON travel_jobs(status, created_at);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  csrf_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);

CREATE INDEX sessions_expiry_idx ON sessions(expires_at);

CREATE TABLE agent_keys (
  key_hash TEXT PRIMARY KEY,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 80),
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT,
  expires_at TEXT
);

CREATE TABLE idempotency_keys (
  key TEXT PRIMARY KEY,
  request_hash TEXT NOT NULL,
  response_json TEXT NOT NULL CHECK (json_valid(response_json)),
  created_at TEXT NOT NULL
);

CREATE TABLE property_status_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  property_id TEXT NOT NULL REFERENCES properties(id),
  from_status TEXT REFERENCES statuses(code),
  to_status TEXT NOT NULL REFERENCES statuses(code),
  author TEXT NOT NULL CHECK (author IN ('user', 'agent')),
  created_at TEXT NOT NULL
);

CREATE TABLE app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO statuses (code, label, color, sort_order, is_candidate, active, created_at, updated_at)
VALUES
  ('to_visit', 'À visiter', '#177245', 1, 1, 1, '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z'),
  ('refused', 'Refusé', '#9b3d45', 2, 0, 1, '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z'),
  ('merged', 'Fusionné', '#6b7280', 3, 0, 0, '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z');

INSERT INTO metadata_definitions
  (key, value_type, unit, filterable, state, enum_values_json, author, created_at, updated_at)
VALUES
  ('storage.cellar', 'boolean', NULL, 1, 'active', NULL, 'user', '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z'),
  ('bathroom.type', 'enum', NULL, 1, 'active', '["shower_room","bathroom","bathroom_wc","none"]', 'user', '1970-01-01T00:00:00.000Z', '1970-01-01T00:00:00.000Z');

INSERT INTO app_meta (key, value) VALUES
  ('data_version', '1'),
  ('travel_version', '1'),
  ('schema_version', '2');
