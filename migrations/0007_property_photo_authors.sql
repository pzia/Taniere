ALTER TABLE property_photos
ADD COLUMN author TEXT NOT NULL DEFAULT 'user' CHECK (author IN ('user', 'agent'));

INSERT INTO app_meta (key, value) VALUES ('schema_version', '7')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;

UPDATE app_meta
SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)
WHERE key = 'data_version';
