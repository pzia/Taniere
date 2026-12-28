CREATE TABLE business_actions (
  key TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 2000),
  target TEXT NOT NULL CHECK (target IN ('property', 'global')),
  parameter_schema_json TEXT NOT NULL CHECK (json_valid(parameter_schema_json)),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
  executor_key TEXT CHECK (executor_key IS NULL OR length(executor_key) BETWEEN 1 AND 120),
  author TEXT NOT NULL CHECK (author IN ('user', 'agent')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE business_action_proposals (
  id TEXT PRIMARY KEY,
  action_key TEXT NOT NULL REFERENCES business_actions(key),
  action_version INTEGER NOT NULL CHECK (action_version > 0),
  parameters_json TEXT NOT NULL CHECK (json_valid(parameters_json)),
  justification TEXT NOT NULL CHECK (length(justification) BETWEEN 1 AND 2000),
  evidence_json TEXT NOT NULL CHECK (json_valid(evidence_json)),
  target_versions_json TEXT NOT NULL CHECK (json_valid(target_versions_json)),
  status TEXT NOT NULL CHECK (status IN ('proposed', 'accepted', 'rejected', 'integration_required', 'executed', 'failed')),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
  proposed_by TEXT NOT NULL CHECK (proposed_by IN ('user', 'agent')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  reviewed_by TEXT CHECK (reviewed_by IS NULL OR reviewed_by IN ('user', 'agent')),
  reviewed_at TEXT,
  review_note TEXT CHECK (review_note IS NULL OR length(review_note) <= 1000),
  idempotency_key TEXT NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 8 AND 200),
  request_hash TEXT NOT NULL,
  execution_result_json TEXT CHECK (execution_result_json IS NULL OR json_valid(execution_result_json)),
  error_message TEXT CHECK (error_message IS NULL OR length(error_message) <= 1000)
);

CREATE INDEX business_action_proposals_action_idx
  ON business_action_proposals(action_key, created_at DESC);
CREATE INDEX business_action_proposals_status_idx
  ON business_action_proposals(status, created_at DESC);

CREATE TABLE business_action_audit (
  id TEXT PRIMARY KEY,
  proposal_id TEXT REFERENCES business_action_proposals(id),
  action_key TEXT NOT NULL,
  action_version INTEGER NOT NULL CHECK (action_version > 0),
  status TEXT NOT NULL,
  author TEXT NOT NULL CHECK (author IN ('user', 'agent')),
  details_json TEXT NOT NULL CHECK (json_valid(details_json)),
  created_at TEXT NOT NULL
);

CREATE INDEX business_action_audit_proposal_idx
  ON business_action_audit(proposal_id, created_at);

INSERT INTO business_actions (
  key, name, description, target, parameter_schema_json, version, active,
  executor_key, author, created_at, updated_at
) VALUES (
  'property.add_comment',
  'Ajouter un commentaire au bien',
  'Action allowlistée exécutée uniquement après acceptation puis validation explicite dans l’application.',
  'property',
  '{"type":"object","properties":{"body":{"type":"string","minLength":1,"maxLength":10000}},"required":["body"],"additionalProperties":false}',
  1,
  1,
  'property.add_comment',
  'user',
  '1970-01-01T00:00:00.000Z',
  '1970-01-01T00:00:00.000Z'
);

INSERT INTO app_meta (key, value) VALUES ('schema_version', '4')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;
