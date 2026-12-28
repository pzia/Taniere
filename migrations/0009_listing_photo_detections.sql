CREATE TABLE listing_photo_detections (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id),
  url_id TEXT REFERENCES property_urls(id),
  source_url TEXT NOT NULL,
  final_url TEXT NOT NULL,
  http_status INTEGER NOT NULL,
  author TEXT NOT NULL CHECK (author IN ('user', 'agent')),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 8 AND 200),
  request_hash TEXT NOT NULL,
  response_json TEXT NOT NULL CHECK (json_valid(response_json)),
  created_at TEXT NOT NULL,
  confirmed_at TEXT,
  confirmed_by TEXT CHECK (confirmed_by IS NULL OR confirmed_by IN ('user', 'agent'))
);

CREATE INDEX listing_photo_detections_property_idx
  ON listing_photo_detections(property_id, created_at DESC);

ALTER TABLE property_photos
ADD COLUMN detection_id TEXT REFERENCES listing_photo_detections(id);

CREATE INDEX property_photos_detection_idx
  ON property_photos(detection_id);

INSERT INTO app_meta (key, value) VALUES ('schema_version', '9')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;

UPDATE app_meta
SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)
WHERE key = 'data_version';
