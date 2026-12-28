ALTER TABLE travel_jobs
ADD COLUMN requested_at TEXT;

INSERT INTO app_meta (key, value) VALUES ('schema_version', '10')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;

UPDATE app_meta
SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)
WHERE key = 'data_version';
