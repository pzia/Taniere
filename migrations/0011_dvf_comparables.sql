PRAGMA foreign_keys = ON;

CREATE TABLE dvf_extracts (
  cache_key TEXT PRIMARY KEY,
  resource_id TEXT NOT NULL,
  delivery TEXT NOT NULL,
  delivery_title TEXT NOT NULL,
  zone_json TEXT NOT NULL CHECK (json_valid(zone_json)),
  filters_json TEXT NOT NULL CHECK (json_valid(filters_json)),
  extractor_version TEXT NOT NULL,
  source_url TEXT NOT NULL,
  row_count INTEGER NOT NULL CHECK (row_count >= 0),
  chunk_count INTEGER NOT NULL CHECK (chunk_count >= 0),
  fetched_at TEXT NOT NULL,
  last_verified_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE INDEX dvf_extracts_resource_idx
  ON dvf_extracts(resource_id, delivery, expires_at);

CREATE TABLE dvf_extract_chunks (
  cache_key TEXT NOT NULL REFERENCES dvf_extracts(cache_key),
  chunk_index INTEGER NOT NULL CHECK (chunk_index >= 0),
  rows_json TEXT NOT NULL CHECK (json_valid(rows_json)),
  PRIMARY KEY (cache_key, chunk_index)
);

CREATE TABLE dvf_comparable_calculations (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id),
  property_version INTEGER NOT NULL CHECK (property_version > 0),
  cache_key TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  profile_json TEXT NOT NULL CHECK (json_valid(profile_json)),
  result_json TEXT NOT NULL CHECK (json_valid(result_json)),
  author TEXT NOT NULL CHECK (author IN ('user', 'agent')),
  created_at TEXT NOT NULL
);

CREATE INDEX dvf_comparable_calculations_cache_idx
  ON dvf_comparable_calculations(property_id, cache_key, created_at DESC);
CREATE INDEX dvf_comparable_calculations_history_idx
  ON dvf_comparable_calculations(property_id, created_at DESC);

CREATE TABLE dvf_comparable_locks (
  scope_key TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
