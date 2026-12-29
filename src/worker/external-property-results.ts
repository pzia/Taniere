import {
  normalizeExternalListingUrl,
  parseExternalPropertyResultsParameters,
} from "../shared/external-property-results";
import type { ExternalPropertyResult } from "../shared/external-property-results";
import type { PropertyDetail } from "../shared/types";
import { agentPropertyCreateSchema } from "../shared/validation";
import { bumpDataVersion, now, parseJson } from "./db";
import type { Row } from "./db";
import { ConflictError, ValidationError } from "./errors";
import type { Repository } from "./repository";

interface PreparedResult {
  index: number;
  result: ExternalPropertyResult;
  observationId: string;
  property?: PropertyDetail;
  replayPropertyId?: string;
  observationExists?: boolean;
  urlExists?: boolean;
}

function errorMessage(error: unknown): string {
  return (error instanceof Error ? error.message : "Erreur d’import").slice(
    0,
    500,
  );
}

async function recordObservation(
  db: D1Database,
  property: PropertyDetail,
  result: ExternalPropertyResult,
  observationId: string,
): Promise<{ id: string; version: number }> {
  if (Date.parse(result.source.observed_at) > Date.now() + 300_000) {
    throw new ValidationError(
      "La date d’observation ne peut pas être dans le futur",
    );
  }
  const timestamp = now();
  const existingUrl = property.urls.find(
    (candidate) => candidate.url === result.source.url,
  );
  const urlId = existingUrl?.id ?? crypto.randomUUID();
  const guard =
    "EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)";
  const statements: D1PreparedStatement[] = [];
  if (!existingUrl) {
    statements.push(
      db
        .prepare(
          `INSERT INTO property_urls (id, property_id, url, position, created_at)
          SELECT ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(
          urlId,
          property.id,
          result.source.url,
          property.urls.length,
          timestamp,
          property.id,
          property.version,
        ),
    );
  }
  statements.push(
    db
      .prepare(
        `INSERT INTO listing_observations (
          id, property_id, url_id, observed_at, price_eur, surface_m2, bedrooms, bedrooms_status,
          service_rooms, convertible_rooms, living_room_m2, source, source_reference, confidence, author, created_at
        ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?, NULL, 'user', ?
        WHERE ${guard} AND NOT EXISTS (SELECT 1 FROM listing_observations WHERE id = ?)`,
      )
      .bind(
        observationId,
        property.id,
        urlId,
        result.source.observed_at,
        result.price_eur,
        result.surface_m2,
        result.bedrooms,
        result.bedrooms_status,
        result.source.key,
        result.source.source_reference,
        timestamp,
        property.id,
        property.version,
        observationId,
      ),
    bumpDataVersion(db, { id: property.id, version: property.version }),
    db
      .prepare(
        `UPDATE properties SET version = version + 1, updated_at = ?
        WHERE id = ? AND version = ? AND EXISTS (
          SELECT 1 FROM listing_observations WHERE id = ?
        )`,
      )
      .bind(timestamp, property.id, property.version, observationId),
  );
  const results = await db.batch(statements);
  if (results[results.length - 1]?.meta.changes !== 1) {
    throw new ConflictError(
      "La version du bien a changé pendant l’observation",
    );
  }
  return { id: property.id, version: property.version + 1 };
}

export async function executeExternalPropertyResults(
  db: D1Database,
  repository: Repository,
  proposalId: string,
  parameters: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const payload = parseExternalPropertyResultsParameters(parameters);
  const rows = await db
    .prepare("SELECT property_id, url FROM property_urls")
    .all<Row>();
  const owners = new Map<string, Set<string>>();
  for (const row of rows.results ?? []) {
    try {
      const normalized = normalizeExternalListingUrl(String(row.url));
      const propertyIds = owners.get(normalized) ?? new Set<string>();
      propertyIds.add(String(row.property_id));
      owners.set(normalized, propertyIds);
    } catch {
      continue;
    }
  }

  const prepared: PreparedResult[] = [];
  const batchUrls = new Set<string>();
  for (const [index, result] of payload.results.entries()) {
    if (result.possible_duplicate_property_ids.length > 0) {
      throw new ValidationError(
        "Un doublon potentiel impose une revue séparée avant import",
        { result_index: index },
      );
    }
    if (Date.parse(result.source.observed_at) > Date.now() + 300_000) {
      throw new ValidationError(
        "La date d’observation ne peut pas être dans le futur",
        { result_index: index },
      );
    }
    const normalizedUrl = normalizeExternalListingUrl(result.source.url);
    if (batchUrls.has(normalizedUrl)) {
      throw new ValidationError("Deux résultats portent la même URL", {
        result_index: index,
      });
    }
    batchUrls.add(normalizedUrl);
    const observationId = `external-observation:${proposalId}:${index}`;
    const existingObservation = await db
      .prepare("SELECT property_id FROM listing_observations WHERE id = ?")
      .bind(observationId)
      .first<Row>();
    if (existingObservation) {
      prepared.push({
        index,
        result,
        observationId,
        replayPropertyId: String(existingObservation.property_id),
        observationExists: true,
      });
      continue;
    }

    const idempotencyKey = `external-property:${proposalId}:${index}`;
    if (result.review_action === "create") {
      const existing = await db
        .prepare("SELECT response_json FROM idempotency_keys WHERE key = ?")
        .bind(idempotencyKey)
        .first<Row>();
      if (existing) {
        const response = parseJson<Pick<
          PropertyDetail,
          "id" | "version"
        > | null>(existing.response_json, null);
        if (!response?.id) {
          throw new ConflictError("La création initiale est encore en cours", {
            result_index: index,
          });
        }
        const property = await repository.getProperty(response.id);
        if (property.version !== response.version) {
          throw new ConflictError(
            "La création rejouée a changé de version avant son observation",
            { result_index: index },
          );
        }
        prepared.push({
          index,
          result,
          observationId,
          property,
          replayPropertyId: property.id,
        });
        continue;
      }
    }

    const propertyIds = [...(owners.get(normalizedUrl) ?? [])];
    if (propertyIds.length > 0) {
      if (
        result.review_action === "attach" &&
        propertyIds.length === 1 &&
        propertyIds[0] === result.target_property_id
      ) {
        const property = await repository.getProperty(
          result.target_property_id!,
        );
        if (property.version !== result.target_version) {
          throw new ConflictError("La version du bien cible a changé", {
            result_index: index,
            expected_version: result.target_version,
            actual_version: property.version,
          });
        }
        prepared.push({
          index,
          result,
          observationId,
          property,
          urlExists: true,
        });
        continue;
      }
      throw new ValidationError(
        "Cette URL est déjà associée à un bien ; une revue de doublon séparée est requise",
        { result_index: index, property_ids: propertyIds },
      );
    }

    if (result.review_action === "create") {
      if (result.price_eur === null || result.surface_m2 === null) {
        throw new ValidationError(
          "Prix et surface sont requis pour créer un bien ; conserver null ne permet pas de les convertir en zéro",
          { result_index: index },
        );
      }
      const status = await db
        .prepare("SELECT active FROM statuses WHERE code = ?")
        .bind(result.status_code)
        .first<Row>();
      if (!status || !Number(status.active)) {
        throw new ValidationError("Statut inconnu ou inactif", {
          result_index: index,
          status_code: result.status_code,
        });
      }
      prepared.push({ index, result, observationId });
      continue;
    }

    const property = await repository.getProperty(result.target_property_id!);
    if (property.version !== result.target_version) {
      throw new ConflictError("La version du bien cible a changé", {
        result_index: index,
        expected_version: result.target_version,
        actual_version: property.version,
      });
    }
    if (property.urls.length >= 20) {
      throw new ValidationError("Un bien ne peut pas dépasser 20 URL", {
        result_index: index,
      });
    }
    prepared.push({ index, result, observationId, property });
  }

  const outcomes: Array<Record<string, unknown>> = [];
  for (const item of prepared) {
    const { index, result, observationId } = item;
    const base = {
      index,
      source_key: result.source.key,
      url: result.source.url,
    };
    if (item.observationExists) {
      outcomes.push({
        ...base,
        status:
          result.review_action === "create" ? "created" : "already_present",
        property_id: item.replayPropertyId,
        replayed: true,
        write_occurred: false,
      });
      continue;
    }
    let createdProperty: PropertyDetail | undefined;
    try {
      if (result.review_action === "create") {
        createdProperty =
          item.property ??
          (await repository.createProperty(
            agentPropertyCreateSchema.parse({
              status_code: result.status_code,
              address_label: result.address_label,
              price_eur: result.price_eur,
              surface_m2: result.surface_m2,
              bedrooms: result.bedrooms,
              bedrooms_status: result.bedrooms_status,
              description: result.description,
              urls: [result.source.url],
              idempotency_key: `external-property:${proposalId}:${index}`,
            }),
            "user",
          ));
        const observed = await recordObservation(
          db,
          createdProperty,
          result,
          observationId,
        );
        outcomes.push({
          ...base,
          status: "created",
          property_id: observed.id,
          property_version: observed.version,
          replayed: Boolean(item.replayPropertyId),
          write_occurred: true,
        });
      } else {
        const observed = await recordObservation(
          db,
          item.property!,
          result,
          observationId,
        );
        outcomes.push({
          ...base,
          status: "attached",
          property_id: observed.id,
          property_version: observed.version,
          url_already_present: Boolean(item.urlExists),
          write_occurred: true,
        });
      }
    } catch (error) {
      outcomes.push({
        ...base,
        status: "failed",
        ...(createdProperty
          ? {
              property_id: createdProperty.id,
              property_version: createdProperty.version,
              write_occurred: true,
              incomplete: "property_created_observation_failed",
            }
          : { write_occurred: false }),
        error: errorMessage(error),
      });
    }
  }

  const failedCount = outcomes.filter(
    (outcome) => outcome.status === "failed",
  ).length;
  const writeOccurredCount = outcomes.filter(
    (outcome) => outcome.write_occurred === true,
  ).length;
  const failed = failedCount === outcomes.length && writeOccurredCount === 0;
  return {
    status: failed ? "failed" : "executed",
    partial: failedCount > 0 && !failed,
    imported_count: outcomes.length - failedCount,
    failed_count: failedCount,
    write_occurred_count: writeOccurredCount,
    reference_property_ids: payload.context.reference_property_ids,
    source_errors: payload.source_errors,
    results: outcomes,
  };
}
