CREATE TABLE property_photo_selection (
  property_id TEXT PRIMARY KEY REFERENCES properties(id),
  photo_id TEXT NOT NULL UNIQUE REFERENCES property_photos(id),
  selected_at TEXT NOT NULL
);

CREATE INDEX property_photo_selection_photo_idx
  ON property_photo_selection(photo_id);

INSERT INTO app_meta (key, value) VALUES ('schema_version', '6')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;

UPDATE app_meta
SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)
WHERE key = 'data_version';
