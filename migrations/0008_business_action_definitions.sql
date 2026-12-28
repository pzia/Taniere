CREATE TABLE business_action_definition_proposals (
  id TEXT PRIMARY KEY,
  operation TEXT NOT NULL CHECK (operation IN ('create', 'update', 'set_active')),
  action_key TEXT NOT NULL CHECK (length(action_key) BETWEEN 1 AND 120),
  action_version INTEGER CHECK (action_version IS NULL OR action_version > 0),
  definition_json TEXT NOT NULL CHECK (json_valid(definition_json)),
  justification TEXT NOT NULL CHECK (length(justification) BETWEEN 1 AND 2000),
  status TEXT NOT NULL CHECK (status IN ('proposed', 'applied', 'rejected')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  proposed_by TEXT NOT NULL CHECK (proposed_by IN ('user', 'agent')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  reviewed_by TEXT CHECK (reviewed_by IS NULL OR reviewed_by IN ('user', 'agent')),
  reviewed_at TEXT,
  review_note TEXT CHECK (review_note IS NULL OR length(review_note) <= 1000),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 8 AND 200),
  request_hash TEXT NOT NULL
);

CREATE INDEX business_action_definition_proposals_status_idx
  ON business_action_definition_proposals(status, created_at DESC);
CREATE INDEX business_action_definition_proposals_action_idx
  ON business_action_definition_proposals(action_key, created_at DESC);

ALTER TABLE business_action_audit
ADD COLUMN definition_proposal_id TEXT REFERENCES business_action_definition_proposals(id);

CREATE INDEX business_action_audit_definition_idx
  ON business_action_audit(definition_proposal_id, created_at);

INSERT INTO app_meta (key, value) VALUES ('schema_version', '8')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;

UPDATE app_meta
SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT)
WHERE key = 'data_version';
