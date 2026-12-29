PRAGMA foreign_keys = ON;

INSERT INTO business_actions (
  key, name, description, target, parameter_schema_json, version, active,
  executor_key, author, created_at, updated_at
) VALUES (
  'global.review_external_property_results',
  'Revue des résultats immobiliers externes',
  'Soumet les résultats normalisés d’un agent externe à la revue utilisateur. Création ou rattachement uniquement après acceptation puis exécution explicite, aucune collecte réseau ni fusion automatique.',
  'global',
  '{"type":"object","properties":{"context_json":{"type":"string","minLength":2,"maxLength":20000},"results_json":{"type":"string","minLength":2,"maxLength":200000},"source_errors_json":{"type":"string","minLength":2,"maxLength":20000}},"required":["context_json","results_json","source_errors_json"],"additionalProperties":false}',
  1,
  1,
  NULL,
  'user',
  '1970-01-01T00:00:00.000Z',
  '1970-01-01T00:00:00.000Z'
);

INSERT INTO app_meta (key, value) VALUES ('schema_version', '12')
ON CONFLICT(key) DO UPDATE SET value = excluded.value;
