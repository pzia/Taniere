CREATE TABLE property_photos (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id),
  url_id TEXT REFERENCES property_urls(id),
  url TEXT NOT NULL CHECK (length(url) BETWEEN 1 AND 1000),
  position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
  caption TEXT CHECK (caption IS NULL OR length(caption) <= 500),
  created_at TEXT NOT NULL,
  UNIQUE (property_id, url)
);

CREATE INDEX property_photos_property_idx
  ON property_photos(property_id, position, created_at);

CREATE TABLE property_location_evidence (
  location_id TEXT NOT NULL REFERENCES property_locations(id),
  evidence_type TEXT NOT NULL CHECK (evidence_type IN ('listing', 'observation', 'photo')),
  reference TEXT NOT NULL CHECK (length(reference) BETWEEN 1 AND 500),
  detail TEXT CHECK (detail IS NULL OR length(detail) <= 2000),
  created_at TEXT NOT NULL,
  PRIMARY KEY (location_id, evidence_type, reference)
);

CREATE INDEX property_location_evidence_location_idx
  ON property_location_evidence(location_id, created_at);

CREATE TABLE address_enrichment_proposals (
  property_id TEXT NOT NULL REFERENCES properties(id),
  location_id TEXT NOT NULL UNIQUE REFERENCES property_locations(id),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 8 AND 200),
  request_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX address_enrichment_property_idx
  ON address_enrichment_proposals(property_id, created_at DESC);

INSERT INTO business_actions (
  key, name, description, target, parameter_schema_json, version, active,
  executor_key, author, created_at, updated_at
) VALUES (
  'property.enrich_address',
  'Enrichir une adresse à partir des preuves associées',
  'Analyse uniquement les annonces, observations et photos explicitement associées au bien, et crée une proposition de localisation sans remplacer la position courante.',
  'property',
  '{"type":"object","properties":{"candidate_address":{"type":"string","minLength":3,"maxLength":500},"uncertainty_radius_m":{"type":"integer","minimum":1,"maximum":10000000},"reported_confidence":{"type":"number","minimum":0,"maximum":1},"evidence_refs":{"type":"array","minItems":1,"maxItems":20,"items":{"type":"string"}},"latitude":{"type":"number","minimum":-90,"maximum":90},"longitude":{"type":"number","minimum":-180,"maximum":180},"precision":{"type":"string","enum":["approximate","interpolated","rooftop"]}},"required":["candidate_address","uncertainty_radius_m","reported_confidence","evidence_refs"],"additionalProperties":false}',
  1,
  1,
  NULL,
  'user',
  '1970-01-01T00:00:00.000Z',
  '1970-01-01T00:00:00.000Z'
);

INSERT INTO app_meta (key, value) VALUES ('schema_version', '5')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;
