import type { z } from "zod";
import { filterProperties, evaluateTravel } from "../shared/filters";
import { normalizeListingSourceDomain } from "../shared/listing-source-domains";
import type { ListingSourceDomainInventory } from "../shared/listing-source-domains";
import {
  DEFAULT_TRAVEL_CONTEXT,
  EMPTY_TRAVEL_ENGINE_VERSIONS,
  estimationMatchesTravelContext,
  travelRequestedAt,
} from "../shared/travel-context";
import type { TravelEngineVersions } from "../shared/travel-context";
import type {
  Author,
  AvailabilityStatus,
  BedroomStatus,
  Destination,
  GeocodeResult,
  LinkStatus,
  ListingObservation,
  LocationEvidence,
  LocationEvidenceInput,
  LocationPrecision,
  LocationStatus,
  MergeProposal,
  MetadataDefinition,
  MetadataType,
  MetadataValue,
  Property,
  PropertyComment,
  PropertyDetail,
  PropertyFilters,
  PropertyLocation,
  PropertyMetadata,
  PropertyPhoto,
  PropertyUrl,
  SavedFilter,
  Status,
  TravelDestination,
  TravelEstimation,
  TravelJob,
  TravelMode,
} from "../shared/types";
import {
  bedroomStateError,
  destinationNameKey,
  validateMetadataValue,
} from "../shared/validation";
import type {
  agentLocationSchema,
  agentPropertyCreateSchema,
  agentPropertyUpdateSchema,
  commentInputSchema,
  destinationInputSchema,
  destinationUpdateSchema,
  locationReviewSchema,
  listingObservationSchema,
  mergeProposalInputSchema,
  mergeProposalReviewSchema,
  metadataDefinitionSchema,
  metadataValueSchema,
  photoCreateSchema,
  photoSelectionSchema,
  propertyCreateSchema,
  propertyUpdateSchema,
  savedFilterInputSchema,
  statusInputSchema,
  urlVerificationSchema,
  userLocationSchema,
} from "../shared/validation";
import {
  asBoolean,
  asNullableNumber,
  asNullableString,
  asNumber,
  asString,
  bumpDataVersion,
  cacheTtlSeconds,
  hashText,
  isoFromNow,
  now,
  parseJson,
  requireRow,
  stableJson,
} from "./db";
import type { Row } from "./db";
import { ConflictError, NotFoundError, ValidationError } from "./errors";
import type { TravelQueueMessage, TravelResult } from "./travel";

type PropertyCreateInput =
  | z.infer<typeof propertyCreateSchema>
  | z.infer<typeof agentPropertyCreateSchema>;
type PropertyUpdateInput =
  | z.infer<typeof propertyUpdateSchema>
  | z.infer<typeof agentPropertyUpdateSchema>;
type UserLocationInput = z.infer<typeof userLocationSchema>;
export type AgentLocationInput = z.infer<typeof agentLocationSchema>;
type DestinationInput = z.infer<typeof destinationInputSchema>;
type DestinationUpdateInput = z.infer<typeof destinationUpdateSchema>;
type MetadataDefinitionInput = z.infer<typeof metadataDefinitionSchema>;
type MetadataValueInput = z.infer<typeof metadataValueSchema>;
type SavedFilterInput = z.infer<typeof savedFilterInputSchema>;
type StatusInput = z.infer<typeof statusInputSchema>;
type LocationReviewInput = z.infer<typeof locationReviewSchema>;
type CommentInput = z.infer<typeof commentInputSchema>;
type ListingObservationInput = z.infer<typeof listingObservationSchema>;
type UrlVerificationInput = z.infer<typeof urlVerificationSchema>;
type MergeProposalInput = z.infer<typeof mergeProposalInputSchema>;
type MergeProposalReviewInput = z.infer<typeof mergeProposalReviewSchema>;
type PhotoCreateInput = z.infer<typeof photoCreateSchema>;
type PhotoSelectionInput = z.infer<typeof photoSelectionSchema>;

const PROPERTY_COLUMNS = `
  p.*, s.label AS status_label, s.color AS status_color, s.is_candidate,
  l.id AS location_id, l.property_id AS location_property_id,
  l.normalized_address AS location_normalized_address,
  l.latitude AS location_latitude, l.longitude AS location_longitude,
  l.uncertainty_radius_m AS location_uncertainty_radius_m,
  l.precision AS location_precision, l.source AS location_source,
  l.source_reference AS location_source_reference, l.reason AS location_reason,
  l.status AS location_status, l.reported_confidence AS location_reported_confidence,
  l.validated_confidence AS location_validated_confidence,
  l.verified_by_user AS location_verified_by_user, l.author AS location_author,
  l.created_at AS location_created_at, l.reviewed_at AS location_reviewed_at,
  l.review_note AS location_review_note
`;

const PROPERTY_JOINS = `
  FROM properties p
  JOIN statuses s ON s.code = p.status_code
  LEFT JOIN property_locations l ON l.property_id = p.id AND l.status = 'current'
`;

export class Repository {
  constructor(
    private readonly db: D1Database,
    private readonly queue?: Queue<TravelQueueMessage>,
    private readonly providerKey = "prim:base_schedule",
    private readonly versions: Readonly<TravelEngineVersions> = EMPTY_TRAVEL_ENGINE_VERSIONS,
  ) {}

  private mapLocation(row: Row, prefix = ""): PropertyLocation {
    const key = (name: string) => (prefix ? `${prefix}${name}` : name);
    return {
      id: asString(row[key("id")]),
      property_id: asString(row[key("property_id")]),
      normalized_address: asString(row[key("normalized_address")]),
      latitude: asNumber(row[key("latitude")]),
      longitude: asNumber(row[key("longitude")]),
      uncertainty_radius_m: asNullableNumber(row[key("uncertainty_radius_m")]),
      precision: asString(row[key("precision")]) as LocationPrecision,
      source: asString(row[key("source")]),
      source_reference: asNullableString(row[key("source_reference")]),
      reason: asString(row[key("reason")]),
      status: asString(row[key("status")]) as LocationStatus,
      reported_confidence: asNullableNumber(row[key("reported_confidence")]),
      validated_confidence: asNullableNumber(row[key("validated_confidence")]),
      verified_by_user: asBoolean(row[key("verified_by_user")]),
      author: asString(row[key("author")]) as Author,
      created_at: asString(row[key("created_at")]),
      reviewed_at: asNullableString(row[key("reviewed_at")]),
      review_note: asNullableString(row[key("review_note")]),
      evidence: [],
    };
  }

  private mapLocationEvidence(row: Row): LocationEvidence {
    return {
      location_id: asString(row.location_id),
      type: asString(row.evidence_type) as LocationEvidence["type"],
      reference: asString(row.reference),
      detail: asNullableString(row.detail),
      created_at: asString(row.created_at),
    };
  }

  private mapPropertyPhoto(row: Row): PropertyPhoto {
    return {
      id: asString(row.id),
      property_id: asString(row.property_id),
      author: asString(row.author) as Author,
      url_id: asNullableString(row.url_id),
      detection_id: asNullableString(row.detection_id),
      url: asString(row.url),
      position: asNumber(row.position),
      caption: asNullableString(row.caption),
      is_significant: asBoolean(row.is_significant),
      created_at: asString(row.created_at),
    };
  }

  private mapProperty(row: Row): Property {
    const location = row.location_id
      ? this.mapLocation({
          id: row.location_id,
          property_id: row.location_property_id,
          normalized_address: row.location_normalized_address,
          latitude: row.location_latitude,
          longitude: row.location_longitude,
          uncertainty_radius_m: row.location_uncertainty_radius_m,
          precision: row.location_precision,
          source: row.location_source,
          source_reference: row.location_source_reference,
          reason: row.location_reason,
          status: row.location_status,
          reported_confidence: row.location_reported_confidence,
          validated_confidence: row.location_validated_confidence,
          verified_by_user: row.location_verified_by_user,
          author: row.location_author,
          created_at: row.location_created_at,
          reviewed_at: row.location_reviewed_at,
          review_note: row.location_review_note,
        })
      : null;
    return {
      id: asString(row.id),
      numeric_id: asNumber(row.numeric_id),
      version: asNumber(row.version),
      status_code: asString(row.status_code),
      status_label: asString(row.status_label),
      status_color: asString(row.status_color),
      is_candidate: asBoolean(row.is_candidate),
      address_label: asString(row.address_label),
      price_eur: asNumber(row.price_eur),
      surface_m2: asNumber(row.surface_m2),
      bedrooms: asNullableNumber(row.bedrooms),
      bedrooms_status: asString(row.bedrooms_status) as BedroomStatus,
      service_rooms: asNullableNumber(row.service_rooms),
      convertible_rooms: asNullableNumber(row.convertible_rooms),
      living_room_m2: asNullableNumber(row.living_room_m2),
      ceiling_height_m: asNullableNumber(row.ceiling_height_m),
      building_year: asNullableNumber(row.building_year),
      description: asNullableString(row.description),
      user_notes: asString(row.user_notes),
      agent_notes: asString(row.agent_notes),
      agent_notes_last_writer: asString(row.agent_notes_last_writer) as Author,
      merged_into_property_id: asNullableString(row.merged_into_property_id),
      created_at: asString(row.created_at),
      updated_at: asString(row.updated_at),
      location,
      cover_photo: null,
      metadata: [],
      urls: [],
      travel: [],
    };
  }

  private mapPropertyUrl(row: Row): PropertyUrl {
    return {
      id: asString(row.id),
      property_id: asString(row.property_id),
      url: asString(row.url),
      position: asNumber(row.position),
      created_at: asString(row.created_at),
      last_verified_at: asNullableString(row.last_verified_at),
      link_status: asString(row.link_status) as LinkStatus,
      availability: asString(row.availability) as AvailabilityStatus,
    };
  }

  private mapListingObservation(row: Row): ListingObservation {
    return {
      id: asString(row.id),
      property_id: asString(row.property_id),
      url_id: asString(row.url_id),
      url: asString(row.url),
      observed_at: asString(row.observed_at),
      price_eur: asNullableNumber(row.price_eur),
      surface_m2: asNullableNumber(row.surface_m2),
      bedrooms: asNullableNumber(row.bedrooms),
      bedrooms_status: asString(row.bedrooms_status) as BedroomStatus,
      service_rooms: asNullableNumber(row.service_rooms),
      convertible_rooms: asNullableNumber(row.convertible_rooms),
      living_room_m2: asNullableNumber(row.living_room_m2),
      source: asString(row.source),
      source_reference: asNullableString(row.source_reference),
      confidence: asNullableNumber(row.confidence),
      author: asString(row.author) as Author,
      created_at: asString(row.created_at),
    };
  }

  private mapMergeProposal(row: Row): MergeProposal {
    return {
      id: asString(row.id),
      source_property_id: asString(row.source_property_id),
      target_property_id: asString(row.target_property_id),
      reason: asString(row.reason),
      status: asString(row.status) as MergeProposal["status"],
      proposed_by: asString(row.proposed_by) as Author,
      created_at: asString(row.created_at),
      reviewed_at: asNullableString(row.reviewed_at),
      review_note: asNullableString(row.review_note),
    };
  }

  private async hydrateProperty(
    property: Property,
    details = false,
  ): Promise<Property | PropertyDetail> {
    const [
      coverResult,
      metadataResult,
      urlsResult,
      aggregateResult,
      locationsResult,
      evidenceResult,
      photosResult,
      commentsResult,
      observationsResult,
      mergesResult,
    ] = await Promise.all([
      this.db
        .prepare(
          `SELECT p.*, 1 AS is_significant FROM property_photo_selection selection
          JOIN property_photos p ON p.id = selection.photo_id
          WHERE selection.property_id = ?`,
        )
        .bind(property.id)
        .first<Row>(),
      this.db
        .prepare(
          `SELECT pm.definition_key, pm.value_json, pm.source, pm.confidence, pm.updated_at,
        md.value_type, md.unit FROM property_metadata pm
        JOIN metadata_definitions md ON md.key = pm.definition_key
        WHERE pm.property_id = ? ORDER BY pm.definition_key`,
        )
        .bind(property.id)
        .all<Row>(),
      this.db
        .prepare(
          "SELECT * FROM property_urls WHERE property_id = ? ORDER BY position",
        )
        .bind(property.id)
        .all<Row>(),
      property.location
        ? this.db
            .prepare(
              `SELECT travel_estimations.*, destinations.name AS destination_name FROM travel_estimations
            JOIN destinations ON destinations.id = travel_estimations.destination_id
            WHERE location_id = ? AND provider_key = ? AND expires_at > ?
            ORDER BY fetched_at DESC`,
            )
            .bind(property.location.id, this.providerKey, now())
            .all<Row>()
        : Promise.resolve({ results: [] }),
      details
        ? this.db
            .prepare(
              "SELECT * FROM property_locations WHERE property_id = ? ORDER BY created_at DESC",
            )
            .bind(property.id)
            .all<Row>()
        : Promise.resolve({ results: [] }),
      property.location || details
        ? this.db
            .prepare(
              `SELECT e.* FROM property_location_evidence e
              JOIN property_locations l ON l.id = e.location_id
              WHERE l.property_id = ?
              ORDER BY e.created_at, e.evidence_type, e.reference`,
            )
            .bind(property.id)
            .all<Row>()
        : Promise.resolve({ results: [] }),
      details
        ? this.db
            .prepare(
              `SELECT p.*, CASE WHEN selection.photo_id IS NOT NULL THEN 1 ELSE 0 END AS is_significant
              FROM property_photos p
              LEFT JOIN property_photo_selection selection
                ON selection.property_id = p.property_id AND selection.photo_id = p.id
              WHERE p.property_id = ? ORDER BY p.position, p.created_at`,
            )
            .bind(property.id)
            .all<Row>()
        : Promise.resolve({ results: [] }),
      details
        ? this.db
            .prepare(
              "SELECT * FROM comments WHERE property_id = ? ORDER BY created_at DESC",
            )
            .bind(property.id)
            .all<Row>()
        : Promise.resolve({ results: [] }),
      details
        ? this.db
            .prepare(
              `SELECT lo.*, pu.url FROM listing_observations lo
          JOIN property_urls pu ON pu.id = lo.url_id
          WHERE lo.property_id = ? ORDER BY lo.observed_at DESC`,
            )
            .bind(property.id)
            .all<Row>()
        : Promise.resolve({ results: [] }),
      details
        ? this.db
            .prepare(
              `SELECT * FROM property_merge_proposals
          WHERE source_property_id = ? OR target_property_id = ? ORDER BY created_at DESC`,
            )
            .bind(property.id, property.id)
            .all<Row>()
        : Promise.resolve({ results: [] }),
    ]);

    const evidenceByLocation = new Map<string, LocationEvidence[]>();
    for (const row of evidenceResult.results ?? []) {
      const evidence = this.mapLocationEvidence(row);
      const group = evidenceByLocation.get(evidence.location_id) ?? [];
      group.push(evidence);
      evidenceByLocation.set(evidence.location_id, group);
    }
    const withEvidence = (location: PropertyLocation): PropertyLocation => ({
      ...location,
      evidence: evidenceByLocation.get(location.id) ?? [],
    });
    if (property.location) property.location = withEvidence(property.location);

    property.cover_photo = coverResult
      ? this.mapPropertyPhoto(coverResult)
      : null;
    property.metadata = (metadataResult.results ?? []).map(
      (row): PropertyMetadata => ({
        definition_key: asString(row.definition_key),
        value: parseJson<MetadataValue>(row.value_json, ""),
        source: asString(row.source),
        confidence: asNullableNumber(row.confidence),
        value_type: asString(row.value_type) as MetadataType,
        unit: asNullableString(row.unit),
        updated_at: asString(row.updated_at),
      }),
    );
    property.urls = (urlsResult.results ?? []).map((row) =>
      this.mapPropertyUrl(row),
    );
    const travelGroups = new Map<string, Row[]>();
    const hydrationTime = new Date();
    for (const row of aggregateResult.results ?? []) {
      const estimation = parseJson<TravelEstimation | undefined>(
        row.estimation_json,
        undefined,
      );
      if (
        !estimationMatchesTravelContext(
          estimation,
          asString(row.context_key),
          this.versions,
          hydrationTime,
        )
      ) {
        continue;
      }
      const key = JSON.stringify([
        row.destination_id,
        row.destination_version,
        row.context_key,
        row.provider_key,
      ]);
      const group = travelGroups.get(key) ?? [];
      group.push(row);
      travelGroups.set(key, group);
    }
    property.travel = [...travelGroups.values()].map((rows) => {
      const valid = rows
        .filter(
          (row) =>
            row.status === "ok" &&
            asNullableNumber(row.duration_seconds) !== null,
        )
        .sort(
          (left, right) =>
            asNumber(left.duration_seconds) - asNumber(right.duration_seconds),
        );
      const best = valid[0];
      const first = rows[0]!;
      const radius = property.location?.uncertainty_radius_m ?? null;
      return {
        context_key: asString(first.context_key),
        destination_id: asString(first.destination_id),
        name: asString(first.destination_name),
        destination_version: asNumber(first.destination_version),
        active: true,
        included: false,
        filtered: false,
        max_seconds: null,
        duration_seconds: best ? asNumber(best.duration_seconds) : null,
        best_mode: best ? (asString(best.mode) as TravelMode) : null,
        distance_m: best ? asNullableNumber(best.distance_m) : null,
        partial: valid.length === 1,
        approximate: radius !== null && radius > 0,
        uncertainty_radius_m: radius,
        threshold_passed: null,
        error: best ? null : asNullableString(first.error_message),
        error_code: best
          ? undefined
          : (asNullableString(first.error_code) ?? undefined),
        estimation: parseJson<TravelEstimation | undefined>(
          (best ?? first).estimation_json,
          undefined,
        ),
      } satisfies TravelDestination;
    });
    if (!details) return property;
    return {
      ...property,
      locations: (locationsResult.results ?? []).map((row) =>
        withEvidence(this.mapLocation(row)),
      ),
      photos: (photosResult.results ?? []).map((row) =>
        this.mapPropertyPhoto(row),
      ),
      comments: (commentsResult.results ?? []).map((row): PropertyComment => ({
        id: asString(row.id),
        property_id: asString(row.property_id),
        body: asString(row.body),
        origin: asString(row.origin) as Author,
        created_at: asString(row.created_at),
        updated_at: asString(row.updated_at),
      })),
      listing_observations: (observationsResult.results ?? []).map((row) =>
        this.mapListingObservation(row),
      ),
      merge_proposals: (mergesResult.results ?? []).map((row) =>
        this.mapMergeProposal(row),
      ),
    };
  }

  private async propertyRow(id: string): Promise<Row> {
    return requireRow(
      this.db,
      `SELECT ${PROPERTY_COLUMNS} ${PROPERTY_JOINS} WHERE p.id = ?`,
      [id],
    );
  }

  async getProperty(id: string): Promise<PropertyDetail> {
    const property = this.mapProperty(await this.propertyRow(id));
    const hydrated = (await this.hydrateProperty(
      property,
      true,
    )) as PropertyDetail;
    const destinations = await this.listDestinations();
    return evaluateTravel(
      hydrated,
      { candidates_only: false, destination_limits: [] },
      destinations,
    ) as PropertyDetail;
  }

  async listListingSourceDomainInventory(): Promise<ListingSourceDomainInventory> {
    const result = await this.db
      .prepare("SELECT url FROM property_urls")
      .all<Row>();
    const domains = new Set<string>();
    let invalidUrlCount = 0;
    for (const row of result.results ?? []) {
      const value = asString(row.url);
      const domain = /^https?:\/\//i.test(value)
        ? normalizeListingSourceDomain(value)
        : null;
      if (domain) domains.add(domain);
      else invalidUrlCount += 1;
    }
    return {
      domains: [...domains].sort((left, right) => left.localeCompare(right)),
      invalidUrlCount,
    };
  }

  async listProperties(filters: PropertyFilters): Promise<Property[]> {
    const destinations = await this.listDestinations();
    this.validateFilterDestinations(filters, destinations);
    await this.validateMetadataFilters(filters);
    const rows = await this.db
      .prepare(
        `SELECT ${PROPERTY_COLUMNS} ${PROPERTY_JOINS} ORDER BY p.numeric_id`,
      )
      .all<Row>();
    const properties = await Promise.all(
      (rows.results ?? []).map(
        async (row) =>
          (await this.hydrateProperty(this.mapProperty(row))) as Property,
      ),
    );
    return filterProperties(properties, filters, destinations);
  }

  async createProperty(
    input: PropertyCreateInput,
    author: Author,
  ): Promise<PropertyDetail> {
    const bedroomError = bedroomStateError(
      input.bedrooms,
      input.bedrooms_status,
    );
    if (bedroomError) throw new ValidationError(bedroomError);
    const status = await this.db
      .prepare("SELECT active FROM statuses WHERE code = ?")
      .bind(input.status_code)
      .first<Row>();
    if (!status || !asBoolean(status.active))
      throw new ValidationError("Statut inconnu ou inactif", {
        status_code: input.status_code,
      });
    const id = crypto.randomUUID();
    const timestamp = now();
    const userNotes = "user_notes" in input ? input.user_notes : "";
    const agentNotes = "agent_notes" in input ? input.agent_notes : "";
    const idempotencyKey =
      "idempotency_key" in input ? input.idempotency_key : undefined;
    const requestHash = idempotencyKey
      ? await hashText(stableJson(input))
      : null;

    if (idempotencyKey && requestHash) {
      const existing = await this.db
        .prepare("SELECT * FROM idempotency_keys WHERE key = ?")
        .bind(idempotencyKey)
        .first<Row>();
      if (existing) {
        if (existing.request_hash !== requestHash)
          throw new ConflictError(
            "Clé d’idempotence déjà utilisée avec un autre corps",
          );
        const response = parseJson<PropertyDetail | null>(
          existing.response_json,
          null,
        );
        if (!response)
          throw new ConflictError("La création initiale est encore en cours");
        return response;
      }
    }

    const statements: D1PreparedStatement[] = [];
    if (idempotencyKey && requestHash) {
      statements.push(
        this.db
          .prepare(
            "INSERT INTO idempotency_keys (key, request_hash, response_json, created_at) VALUES (?, ?, '{}', ?)",
          )
          .bind(idempotencyKey, requestHash, timestamp),
      );
    }
    statements.push(
      this.db
        .prepare(
          `INSERT INTO properties (
        id, version, status_code, address_label, price_eur, surface_m2, bedrooms, bedrooms_status,
        service_rooms, convertible_rooms, living_room_m2, ceiling_height_m, building_year,
        description, user_notes, agent_notes, agent_notes_last_writer, created_at, updated_at
      ) VALUES (?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          input.status_code,
          input.address_label,
          input.price_eur,
          input.surface_m2,
          input.bedrooms,
          input.bedrooms_status,
          input.service_rooms ?? null,
          input.convertible_rooms ?? null,
          input.living_room_m2 ?? null,
          input.ceiling_height_m ?? null,
          input.building_year ?? null,
          input.description ?? null,
          userNotes,
          agentNotes,
          author === "agent" && agentNotes ? "agent" : "user",
          timestamp,
          timestamp,
        ),
      this.db
        .prepare(
          "INSERT INTO property_status_history (property_id, from_status, to_status, author, created_at) VALUES (?, NULL, ?, ?, ?)",
        )
        .bind(id, input.status_code, author, timestamp),
      bumpDataVersion(this.db),
    );
    input.urls.forEach((url, position) => {
      statements.push(
        this.db
          .prepare(
            "INSERT INTO property_urls (id, property_id, url, position, created_at) VALUES (?, ?, ?, ?, ?)",
          )
          .bind(crypto.randomUUID(), id, url, position, timestamp),
      );
    });
    try {
      await this.db.batch(statements);
    } catch {
      if (idempotencyKey) {
        const existing = await this.db
          .prepare("SELECT * FROM idempotency_keys WHERE key = ?")
          .bind(idempotencyKey)
          .first<Row>();
        if (existing) {
          if (existing.request_hash !== requestHash)
            throw new ConflictError(
              "Clé d’idempotence déjà utilisée avec un autre corps",
            );
          const response = parseJson<PropertyDetail | null>(
            existing.response_json,
            null,
          );
          if (response) return response;
        }
      }
      throw new ValidationError(
        "Création refusée par les contraintes de données",
      );
    }
    const property = await this.getProperty(id);
    if (idempotencyKey) {
      await this.db
        .prepare("UPDATE idempotency_keys SET response_json = ? WHERE key = ?")
        .bind(JSON.stringify(property), idempotencyKey)
        .run();
    }
    return property;
  }

  async updateProperty(
    id: string,
    input: PropertyUpdateInput,
    author: Author,
  ): Promise<PropertyDetail> {
    const existing = await this.getProperty(id);
    if (author === "agent" && "user_notes" in input) {
      throw new ValidationError(
        "user_notes est modifiable uniquement par l’utilisateur",
      );
    }
    const { version, urls, ...fields } = input;
    const entries = Object.entries(fields).filter(
      ([, value]) => value !== undefined,
    );
    if (entries.length === 0 && urls === undefined)
      throw new ValidationError("Aucune modification fournie");
    const allowedFields = new Set([
      "status_code",
      "address_label",
      "price_eur",
      "surface_m2",
      "bedrooms",
      "bedrooms_status",
      "service_rooms",
      "convertible_rooms",
      "living_room_m2",
      "ceiling_height_m",
      "building_year",
      "description",
      "user_notes",
      "agent_notes",
    ]);
    if (entries.some(([key]) => !allowedFields.has(key)))
      throw new ValidationError("Champ de bien non modifiable");
    const bedroomError = bedroomStateError(
      "bedrooms" in fields ? fields.bedrooms : existing.bedrooms,
      fields.bedrooms_status ?? existing.bedrooms_status,
    );
    if (bedroomError) throw new ValidationError(bedroomError);
    if (input.status_code && input.status_code !== existing.status_code) {
      const status = await this.db
        .prepare("SELECT active FROM statuses WHERE code = ?")
        .bind(input.status_code)
        .first<Row>();
      if (!status || !asBoolean(status.active))
        throw new ValidationError("Statut inconnu ou inactif");
    }
    const timestamp = now();
    const sets = entries.map(([key]) => `${key} = ?`);
    const values = entries.map(([, value]) => value ?? null);
    if ("agent_notes" in fields && fields.agent_notes !== undefined) {
      sets.push("agent_notes_last_writer = ?");
      values.push(author);
    }
    sets.push("version = version + 1", "updated_at = ?");
    values.push(timestamp, id, version);
    const guard =
      "EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)";
    const statements: D1PreparedStatement[] = [];
    if (input.status_code && input.status_code !== existing.status_code) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO property_status_history (property_id, from_status, to_status, author, created_at)
        SELECT ?, ?, ?, ?, ? WHERE ${guard}`,
          )
          .bind(
            id,
            existing.status_code,
            input.status_code,
            author,
            timestamp,
            id,
            version,
          ),
      );
    }
    if (urls) {
      const retained = existing.urls.filter((candidate) =>
        urls.includes(candidate.url),
      );
      for (const candidate of existing.urls) {
        if (urls.includes(candidate.url)) continue;
        const observations = await this.db
          .prepare(
            "SELECT COUNT(*) AS count FROM listing_observations WHERE url_id = ?",
          )
          .bind(candidate.id)
          .first<Row>();
        if (asNumber(observations?.count) > 0) {
          throw new ValidationError(
            "Une URL avec observations doit être conservée pour préserver sa source",
            { url_id: candidate.id },
          );
        }
        statements.push(
          this.db
            .prepare(
              `DELETE FROM property_urls WHERE id = ? AND property_id = ? AND ${guard}`,
            )
            .bind(candidate.id, id, id, version),
        );
      }
      for (const candidate of retained) {
        statements.push(
          this.db
            .prepare(
              `UPDATE property_urls SET position = position + 100 WHERE id = ? AND ${guard}`,
            )
            .bind(candidate.id, id, version),
        );
      }
      urls.forEach((url, position) => {
        const candidate = retained.find((item) => item.url === url);
        if (!candidate) return;
        statements.push(
          this.db
            .prepare(
              `UPDATE property_urls SET position = ? WHERE id = ? AND ${guard}`,
            )
            .bind(position, candidate.id, id, version),
        );
      });
      urls.forEach((url, position) => {
        if (existing.urls.some((candidate) => candidate.url === url)) return;
        statements.push(
          this.db
            .prepare(
              `INSERT INTO property_urls (id, property_id, url, position, created_at)
          SELECT ?, ?, ?, ?, ? WHERE ${guard}`,
            )
            .bind(
              crypto.randomUUID(),
              id,
              url,
              position,
              timestamp,
              id,
              version,
            ),
        );
      });
    }
    statements.push(bumpDataVersion(this.db, { id, version }));
    statements.push(
      this.db
        .prepare(
          `UPDATE properties SET ${sets.join(", ")} WHERE id = ? AND version = ?`,
        )
        .bind(...values),
    );
    const results = await this.db.batch(statements);
    if (results[results.length - 1]?.meta.changes !== 1) {
      throw new ConflictError("La version du bien a changé", {
        expected_version: version,
        actual_version: existing.version,
      });
    }
    return this.getProperty(id);
  }

  async updateAgentNotes(
    id: string,
    version: number,
    notes: string,
  ): Promise<PropertyDetail> {
    return this.updateProperty(id, { version, agent_notes: notes }, "agent");
  }

  async addComment(
    propertyId: string,
    input: CommentInput,
    author: Author,
  ): Promise<PropertyDetail> {
    await this.propertyRow(propertyId);
    const id = crypto.randomUUID();
    const timestamp = now();
    const guard =
      "EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)";
    const results = await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO comments (id, property_id, body, origin, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(
          id,
          propertyId,
          input.body,
          author,
          timestamp,
          timestamp,
          propertyId,
          input.version,
        ),
      bumpDataVersion(this.db, { id: propertyId, version: input.version }),
      this.db
        .prepare(
          "UPDATE properties SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
        )
        .bind(timestamp, propertyId, input.version),
    ]);
    if (results[results.length - 1]?.meta.changes !== 1)
      throw new ConflictError("La version du bien a changé");
    return this.getProperty(propertyId);
  }

  async updateComment(
    commentId: string,
    propertyId: string,
    input: CommentInput,
  ): Promise<PropertyDetail> {
    const comment = await this.db
      .prepare("SELECT property_id FROM comments WHERE id = ?")
      .bind(commentId)
      .first<Row>();
    if (!comment || comment.property_id !== propertyId)
      throw new NotFoundError("Commentaire introuvable");
    const timestamp = now();
    const guard =
      "EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)";
    const results = await this.db.batch([
      this.db
        .prepare(
          `UPDATE comments SET body = ?, updated_at = ? WHERE id = ? AND ${guard}`,
        )
        .bind(input.body, timestamp, commentId, propertyId, input.version),
      bumpDataVersion(this.db, { id: propertyId, version: input.version }),
      this.db
        .prepare(
          "UPDATE properties SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
        )
        .bind(timestamp, propertyId, input.version),
    ]);
    if (results[results.length - 1]?.meta.changes !== 1)
      throw new ConflictError("La version du bien a changé");
    return this.getProperty(propertyId);
  }

  async addListingObservation(
    propertyId: string,
    input: ListingObservationInput,
    author: Author,
  ): Promise<PropertyDetail> {
    const property = await this.getProperty(propertyId);
    const bedroomError = bedroomStateError(
      input.bedrooms,
      input.bedrooms_status,
    );
    if (bedroomError) throw new ValidationError(bedroomError);
    const observedAt = input.observed_at ?? now();
    if (Date.parse(observedAt) > Date.now() + 300_000)
      throw new ValidationError(
        "La date d’observation ne peut pas être dans le futur",
      );
    let urlId = property.urls.find(
      (candidate) => candidate.url === input.url,
    )?.id;
    const newUrlId = urlId ?? crypto.randomUUID();
    urlId = newUrlId;
    if (
      !property.urls.some((candidate) => candidate.id === urlId) &&
      property.urls.length >= 20
    ) {
      throw new ValidationError("Vingt URL maximum par bien");
    }
    const timestamp = now();
    const guard =
      "EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)";
    const statements: D1PreparedStatement[] = [];
    if (!property.urls.some((candidate) => candidate.id === urlId)) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO property_urls (id, property_id, url, position, created_at)
        SELECT ?, ?, ?, ?, ? WHERE ${guard}`,
          )
          .bind(
            urlId,
            propertyId,
            input.url,
            property.urls.length,
            timestamp,
            propertyId,
            input.version,
          ),
      );
    }
    statements.push(
      this.db
        .prepare(
          `INSERT INTO listing_observations (
        id, property_id, url_id, observed_at, price_eur, surface_m2, bedrooms, bedrooms_status,
        service_rooms, convertible_rooms, living_room_m2, source, source_reference, confidence, author, created_at
      ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(
          crypto.randomUUID(),
          propertyId,
          urlId,
          observedAt,
          input.price_eur ?? null,
          input.surface_m2 ?? null,
          input.bedrooms,
          input.bedrooms_status,
          input.service_rooms ?? null,
          input.convertible_rooms ?? null,
          input.living_room_m2 ?? null,
          input.source,
          input.source_reference ?? null,
          input.confidence ?? null,
          author,
          timestamp,
          propertyId,
          input.version,
        ),
      bumpDataVersion(this.db, { id: propertyId, version: input.version }),
      this.db
        .prepare(
          "UPDATE properties SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
        )
        .bind(timestamp, propertyId, input.version),
    );
    const results = await this.db.batch(statements);
    if (results[results.length - 1]?.meta.changes !== 1)
      throw new ConflictError("La version du bien a changé");
    return this.getProperty(propertyId);
  }

  async verifyPropertyUrl(
    urlId: string,
    input: UrlVerificationInput,
  ): Promise<PropertyDetail> {
    const row = await this.db
      .prepare("SELECT property_id FROM property_urls WHERE id = ?")
      .bind(urlId)
      .first<Row>();
    if (!row) throw new NotFoundError("URL introuvable");
    const propertyId = asString(row.property_id);
    const verifiedAt = input.verified_at ?? now();
    if (Date.parse(verifiedAt) > Date.now() + 300_000)
      throw new ValidationError(
        "La date de vérification ne peut pas être dans le futur",
      );
    const timestamp = now();
    const guard =
      "EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)";
    const results = await this.db.batch([
      this.db
        .prepare(
          `UPDATE property_urls SET last_verified_at = ?, link_status = ?, availability = ?
        WHERE id = ? AND ${guard}`,
        )
        .bind(
          verifiedAt,
          input.link_status,
          input.availability,
          urlId,
          propertyId,
          input.version,
        ),
      bumpDataVersion(this.db, { id: propertyId, version: input.version }),
      this.db
        .prepare(
          "UPDATE properties SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
        )
        .bind(timestamp, propertyId, input.version),
    ]);
    if (results[results.length - 1]?.meta.changes !== 1)
      throw new ConflictError("La version du bien a changé");
    return this.getProperty(propertyId);
  }

  async listMergeProposals(propertyId?: string): Promise<MergeProposal[]> {
    const result = propertyId
      ? await this.db
          .prepare(
            `SELECT * FROM property_merge_proposals WHERE source_property_id = ? OR target_property_id = ?
        ORDER BY created_at DESC`,
          )
          .bind(propertyId, propertyId)
          .all<Row>()
      : await this.db
          .prepare(
            "SELECT * FROM property_merge_proposals ORDER BY created_at DESC",
          )
          .all<Row>();
    return (result.results ?? []).map((row) => this.mapMergeProposal(row));
  }

  async proposeMerge(
    input: MergeProposalInput,
    author: Author,
  ): Promise<MergeProposal> {
    const [source, target] = await Promise.all([
      this.getProperty(input.source_property_id),
      this.getProperty(input.target_property_id),
    ]);
    if (
      source.version !== input.source_version ||
      target.version !== input.target_version
    ) {
      throw new ConflictError("L’une des fiches a changé depuis la lecture");
    }
    if (source.merged_into_property_id || target.merged_into_property_id) {
      throw new ValidationError(
        "Une fiche déjà fusionnée ne peut pas participer à une nouvelle proposition",
      );
    }
    const duplicate = await this.db
      .prepare(
        `SELECT id FROM property_merge_proposals WHERE status = 'proposed'
      AND ((source_property_id = ? AND target_property_id = ?) OR (source_property_id = ? AND target_property_id = ?))`,
      )
      .bind(
        input.source_property_id,
        input.target_property_id,
        input.target_property_id,
        input.source_property_id,
      )
      .first<Row>();
    if (duplicate)
      throw new ConflictError(
        "Une proposition de fusion est déjà en attente pour ces fiches",
      );
    const id = crypto.randomUUID();
    const timestamp = now();
    await this.db
      .prepare(
        `INSERT INTO property_merge_proposals (
      id, source_property_id, target_property_id, source_version, target_version, reason, proposed_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        input.source_property_id,
        input.target_property_id,
        input.source_version,
        input.target_version,
        input.reason,
        author,
        timestamp,
      )
      .run();
    return this.mapMergeProposal(
      await requireRow(
        this.db,
        "SELECT * FROM property_merge_proposals WHERE id = ?",
        [id],
      ),
    );
  }

  async reviewMergeProposal(
    proposalId: string,
    input: MergeProposalReviewInput,
  ): Promise<PropertyDetail> {
    const proposal = this.mapMergeProposal(
      await requireRow(
        this.db,
        "SELECT * FROM property_merge_proposals WHERE id = ?",
        [proposalId],
      ),
    );
    if (proposal.status !== "proposed")
      throw new ValidationError("Cette proposition a déjà été revue");
    const sourceId = proposal.source_property_id;
    const targetId = proposal.target_property_id;
    const timestamp = now();
    if (input.action === "reject") {
      const [source, target] = await Promise.all([
        this.getProperty(sourceId),
        this.getProperty(targetId),
      ]);
      if (
        source.version !== input.source_version ||
        target.version !== input.target_version
      ) {
        throw new ConflictError("L’une des fiches a changé depuis la lecture");
      }
      const result = await this.db
        .prepare(
          "UPDATE property_merge_proposals SET status = 'rejected', reviewed_at = ?, review_note = ? WHERE id = ? AND status = 'proposed'",
        )
        .bind(timestamp, input.review_note ?? null, proposalId)
        .run();
      if (!result.meta.changes)
        throw new ConflictError("La proposition a déjà été revue");
      return this.getProperty(targetId);
    }
    const bothOldVersions = `EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)
      AND EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)`;
    const proposalPending =
      "EXISTS (SELECT 1 FROM property_merge_proposals WHERE id = ? AND status = 'proposed')";
    const results = await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO property_status_history (property_id, from_status, to_status, author, created_at)
        SELECT ?, status_code, 'merged', 'user', ? FROM properties WHERE id = ? AND version = ?
        AND EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?) AND ${proposalPending}`,
        )
        .bind(
          sourceId,
          timestamp,
          sourceId,
          input.source_version,
          targetId,
          input.target_version,
          proposalId,
        ),
      bumpDataVersion(this.db),
      this.db
        .prepare(
          `UPDATE properties SET
        status_code = CASE WHEN id = ? THEN 'merged' ELSE status_code END,
        merged_into_property_id = CASE WHEN id = ? THEN ? ELSE merged_into_property_id END,
        version = version + 1, updated_at = ?
        WHERE ((id = ? AND version = ?) OR (id = ? AND version = ?))
        AND ${bothOldVersions} AND ${proposalPending}`,
        )
        .bind(
          sourceId,
          sourceId,
          targetId,
          timestamp,
          sourceId,
          input.source_version,
          targetId,
          input.target_version,
          sourceId,
          input.source_version,
          targetId,
          input.target_version,
          proposalId,
        ),
      this.db
        .prepare(
          `UPDATE property_merge_proposals SET status = 'accepted', reviewed_at = ?, review_note = ?
        WHERE id = ? AND status = 'proposed' AND EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)
        AND EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)`,
        )
        .bind(
          timestamp,
          input.review_note ?? null,
          proposalId,
          sourceId,
          input.source_version + 1,
          targetId,
          input.target_version + 1,
        ),
    ]);
    if (results[2]?.meta.changes !== 2 || results[3]?.meta.changes !== 1) {
      throw new ConflictError(
        "Les versions des fiches ou la proposition ont changé pendant la fusion",
      );
    }
    return this.getProperty(targetId);
  }

  async listStatuses(): Promise<Status[]> {
    const result = await this.db
      .prepare("SELECT * FROM statuses ORDER BY sort_order, code")
      .all<Row>();
    return (result.results ?? []).map((row) => ({
      code: asString(row.code),
      label: asString(row.label),
      color: asString(row.color),
      sort_order: asNumber(row.sort_order),
      is_candidate: asBoolean(row.is_candidate),
      active: asBoolean(row.active),
    }));
  }

  async createStatus(input: StatusInput): Promise<Status[]> {
    const timestamp = now();
    try {
      await this.db
        .prepare(
          `INSERT INTO statuses (code, label, color, sort_order, is_candidate, active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          input.code,
          input.label,
          input.color,
          input.sort_order,
          input.is_candidate ? 1 : 0,
          input.active ? 1 : 0,
          timestamp,
          timestamp,
        )
        .run();
    } catch {
      throw new ValidationError("Code de statut déjà utilisé");
    }
    return this.listStatuses();
  }

  async updateStatus(code: string, input: StatusInput): Promise<Status[]> {
    if (code !== input.code)
      throw new ValidationError("Le code d’un statut est immuable");
    const result = await this.db
      .prepare(
        `UPDATE statuses SET label = ?, color = ?, sort_order = ?, is_candidate = ?, active = ?, updated_at = ?
      WHERE code = ?`,
      )
      .bind(
        input.label,
        input.color,
        input.sort_order,
        input.is_candidate ? 1 : 0,
        input.active ? 1 : 0,
        now(),
        code,
      )
      .run();
    if (!result.meta.changes) throw new NotFoundError("Statut introuvable");
    await bumpDataVersion(this.db).run();
    return this.listStatuses();
  }

  async listMetadataDefinitions(): Promise<MetadataDefinition[]> {
    const result = await this.db
      .prepare("SELECT * FROM metadata_definitions ORDER BY key")
      .all<Row>();
    return (result.results ?? []).map((row) => ({
      key: asString(row.key),
      value_type: asString(row.value_type) as MetadataType,
      unit: asNullableString(row.unit),
      filterable: asBoolean(row.filterable),
      state: asString(row.state) as MetadataDefinition["state"],
      enum_values: parseJson<string[] | null>(row.enum_values_json, null),
      author: asString(row.author) as Author,
      created_at: asString(row.created_at),
      updated_at: asString(row.updated_at),
    }));
  }

  async createMetadataDefinition(
    input: MetadataDefinitionInput,
    author: Author,
  ): Promise<MetadataDefinition[]> {
    const timestamp = now();
    const state = author === "agent" ? "proposed" : input.state;
    try {
      await this.db
        .prepare(
          `INSERT INTO metadata_definitions
        (key, value_type, unit, filterable, state, enum_values_json, author, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          input.key,
          input.value_type,
          input.unit ?? null,
          input.filterable ? 1 : 0,
          state,
          input.enum_values ? JSON.stringify(input.enum_values) : null,
          author,
          timestamp,
          timestamp,
        )
        .run();
    } catch {
      throw new ValidationError("Clé de métadonnée déjà utilisée");
    }
    return this.listMetadataDefinitions();
  }

  async updateMetadataDefinition(
    key: string,
    input: MetadataDefinitionInput,
  ): Promise<MetadataDefinition[]> {
    if (key !== input.key)
      throw new ValidationError("La clé d’une définition est immuable");
    const existing = await this.db
      .prepare(
        "SELECT state, value_type FROM metadata_definitions WHERE key = ?",
      )
      .bind(key)
      .first<Row>();
    if (!existing) throw new NotFoundError("Définition introuvable");
    const values = await this.db
      .prepare(
        "SELECT value_json FROM property_metadata WHERE definition_key = ?",
      )
      .bind(key)
      .all<Row>();
    const rows = values.results ?? [];
    if (
      existing.state !== "active" &&
      input.state === "active" &&
      rows.length > 0
    ) {
      throw new ValidationError("Des valeurs existent déjà pour cette clé");
    }
    if (rows.length > 0 && existing.value_type !== input.value_type) {
      throw new ValidationError(
        "Le type d’une définition utilisée ne peut pas être changé",
      );
    }
    for (const row of rows) {
      const value = parseJson<MetadataValue>(row.value_json, "");
      if (
        !validateMetadataValue(
          input.value_type,
          value,
          input.enum_values ?? null,
        )
      ) {
        throw new ValidationError(
          "La nouvelle définition invaliderait des valeurs existantes",
          { key },
        );
      }
    }
    await this.db
      .prepare(
        `UPDATE metadata_definitions SET value_type = ?, unit = ?, filterable = ?, state = ?,
      enum_values_json = ?, updated_at = ? WHERE key = ?`,
      )
      .bind(
        input.value_type,
        input.unit ?? null,
        input.filterable ? 1 : 0,
        input.state,
        input.enum_values ? JSON.stringify(input.enum_values) : null,
        now(),
        key,
      )
      .run();
    await bumpDataVersion(this.db).run();
    return this.listMetadataDefinitions();
  }

  async setMetadata(
    propertyId: string,
    input: MetadataValueInput,
    author: Author,
  ): Promise<PropertyDetail> {
    const definition = await this.db
      .prepare("SELECT * FROM metadata_definitions WHERE key = ?")
      .bind(input.definition_key)
      .first<Row>();
    if (!definition || definition.state !== "active")
      throw new ValidationError(
        "La définition doit être active avant utilisation",
      );
    const enumValues = parseJson<string[] | null>(
      definition.enum_values_json,
      null,
    );
    if (
      !validateMetadataValue(
        asString(definition.value_type),
        input.value,
        enumValues,
      )
    ) {
      throw new ValidationError(
        "Valeur incompatible avec le type de la métadonnée",
      );
    }
    if (author === "agent" && input.source !== "agent")
      throw new ValidationError("La source agent est obligatoire");
    const timestamp = now();
    const guard =
      "EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)";
    const results = await this.db.batch([
      this.db
        .prepare(
          `DELETE FROM property_metadata WHERE property_id = ? AND definition_key = ? AND ${guard}`,
        )
        .bind(propertyId, input.definition_key, propertyId, input.version),
      this.db
        .prepare(
          `INSERT INTO property_metadata
        (property_id, definition_key, value_json, source, confidence, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ? WHERE ${guard}`,
        )
        .bind(
          propertyId,
          input.definition_key,
          JSON.stringify(input.value),
          input.source,
          input.confidence ?? null,
          timestamp,
          timestamp,
          propertyId,
          input.version,
        ),
      bumpDataVersion(this.db, { id: propertyId, version: input.version }),
      this.db
        .prepare(
          "UPDATE properties SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
        )
        .bind(timestamp, propertyId, input.version),
    ]);
    if (results[results.length - 1]?.meta.changes !== 1)
      throw new ConflictError("La version du bien a changé");
    return this.getProperty(propertyId);
  }

  private mapDestination(row: Row): Destination {
    return {
      id: asString(row.id),
      name: asString(row.name),
      name_key: asString(row.name_key),
      address_label: asString(row.address_label),
      latitude: asNullableNumber(row.latitude),
      longitude: asNullableNumber(row.longitude),
      active: asBoolean(row.active),
      version: asNumber(row.version),
      created_at: asString(row.created_at),
      updated_at: asString(row.updated_at),
    };
  }

  async listDestinations(): Promise<Destination[]> {
    const result = await this.db
      .prepare("SELECT * FROM destinations ORDER BY name COLLATE NOCASE")
      .all<Row>();
    return (result.results ?? []).map((row) => this.mapDestination(row));
  }

  async createDestination(
    input: DestinationInput,
    maxActive: number,
  ): Promise<Destination> {
    const nameKey = destinationNameKey(input.name);
    const duplicate = await this.db
      .prepare("SELECT id FROM destinations WHERE name_key = ?")
      .bind(nameKey)
      .first<Row>();
    if (duplicate)
      throw new ValidationError("Une destination équivalente existe déjà");
    if (input.active) {
      const count = await this.db
        .prepare("SELECT COUNT(*) AS count FROM destinations WHERE active = 1")
        .first<Row>();
      if (asNumber(count?.count) >= maxActive)
        throw new ValidationError(
          `Maximum de ${maxActive} destinations actives atteint`,
        );
    }
    const destination: Destination = {
      id: crypto.randomUUID(),
      name: input.name,
      name_key: nameKey,
      address_label: input.address_label,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      active: input.active,
      version: 1,
      created_at: now(),
      updated_at: now(),
    };
    await this.db
      .prepare(
        `INSERT INTO destinations
      (id, name, name_key, address_label, latitude, longitude, active, version, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      )
      .bind(
        destination.id,
        destination.name,
        nameKey,
        destination.address_label,
        destination.latitude,
        destination.longitude,
        destination.active ? 1 : 0,
        destination.created_at,
        destination.updated_at,
      )
      .run();
    await bumpDataVersion(this.db).run();
    return destination;
  }

  async updateDestination(
    id: string,
    input: DestinationUpdateInput,
    maxActive: number,
  ): Promise<Destination> {
    const existingRow = await requireRow(
      this.db,
      "SELECT * FROM destinations WHERE id = ?",
      [id],
    );
    const existing = this.mapDestination(existingRow);
    const nameKey = destinationNameKey(input.name);
    const duplicate = await this.db
      .prepare("SELECT id FROM destinations WHERE name_key = ? AND id <> ?")
      .bind(nameKey, id)
      .first<Row>();
    if (duplicate)
      throw new ValidationError("Une destination équivalente existe déjà");
    if (input.active && !existing.active) {
      const count = await this.db
        .prepare("SELECT COUNT(*) AS count FROM destinations WHERE active = 1")
        .first<Row>();
      if (asNumber(count?.count) >= maxActive)
        throw new ValidationError(
          `Maximum de ${maxActive} destinations actives atteint`,
        );
    }
    const timestamp = now();
    const result = await this.db
      .prepare(
        `UPDATE destinations SET name = ?, name_key = ?, address_label = ?, latitude = ?,
      longitude = ?, active = ?, version = version + 1, updated_at = ? WHERE id = ? AND version = ?`,
      )
      .bind(
        input.name,
        nameKey,
        input.address_label,
        input.latitude ?? null,
        input.longitude ?? null,
        input.active ? 1 : 0,
        timestamp,
        id,
        input.version,
      )
      .run();
    if (!result.meta.changes)
      throw new ConflictError("La version de la destination a changé");
    await bumpDataVersion(this.db).run();
    const updated = this.mapDestination(
      await requireRow(this.db, "SELECT * FROM destinations WHERE id = ?", [
        id,
      ]),
    );
    return updated;
  }

  private validateFilterDestinations(
    filters: PropertyFilters,
    destinations: Destination[],
  ): void {
    const active = destinations.filter((destination) => destination.active);
    for (const limit of filters.destination_limits) {
      if (
        !active.some((destination) => destination.id === limit.destination_id)
      ) {
        throw new ValidationError(
          "Destination inactive ou inconnue dans le filtre",
          { destination_id: limit.destination_id },
        );
      }
    }
  }

  private async validateMetadataFilters(
    filters: PropertyFilters,
  ): Promise<void> {
    const definitions = await this.listMetadataDefinitions();
    for (const [key, value] of Object.entries(filters.metadata ?? {})) {
      const definition = definitions.find((candidate) => candidate.key === key);
      if (
        !definition ||
        definition.state !== "active" ||
        !definition.filterable
      ) {
        throw new ValidationError(
          "Métadonnée de filtre inactive ou non filtrable",
          { key },
        );
      }
      if (
        !validateMetadataValue(
          definition.value_type,
          value,
          definition.enum_values,
        )
      ) {
        throw new ValidationError(
          "Valeur de filtre incompatible avec la métadonnée",
          { key },
        );
      }
    }
  }

  async listSavedFilters(): Promise<SavedFilter[]> {
    const filters = await this.db
      .prepare("SELECT * FROM saved_filters ORDER BY name")
      .all<Row>();
    return Promise.all(
      (filters.results ?? []).map(async (row) => {
        const limits = await this.db
          .prepare(
            "SELECT destination_id, max_seconds FROM saved_filter_destinations WHERE filter_id = ? ORDER BY position",
          )
          .bind(row.id)
          .all<Row>();
        return {
          id: asString(row.id),
          name: asString(row.name),
          criteria: parseJson<SavedFilter["criteria"]>(row.criteria_json, {}),
          candidates_only: asBoolean(row.candidates_only),
          destination_limits: (limits.results ?? []).map((limit) => ({
            destination_id: asString(limit.destination_id),
            max_seconds: asNumber(limit.max_seconds),
          })),
          created_at: asString(row.created_at),
          updated_at: asString(row.updated_at),
        };
      }),
    );
  }

  async saveFilter(
    input: SavedFilterInput,
    id: string = crypto.randomUUID(),
  ): Promise<SavedFilter> {
    const destinations = await this.listDestinations();
    this.validateFilterDestinations(input.filters, destinations);
    await this.validateMetadataFilters(input.filters);
    const {
      destination_limits: limits,
      candidates_only: candidatesOnly,
      ...criteria
    } = input.filters;
    const timestamp = now();
    const statements: D1PreparedStatement[] = [
      this.db
        .prepare(
          `INSERT INTO saved_filters (id, name, criteria_json, candidates_only, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, criteria_json = excluded.criteria_json,
        candidates_only = excluded.candidates_only, updated_at = excluded.updated_at`,
        )
        .bind(
          id,
          input.name,
          stableJson(criteria),
          candidatesOnly ? 1 : 0,
          timestamp,
          timestamp,
        ),
      this.db
        .prepare("DELETE FROM saved_filter_destinations WHERE filter_id = ?")
        .bind(id),
    ];
    limits.forEach((limit, position) =>
      statements.push(
        this.db
          .prepare(
            `INSERT INTO saved_filter_destinations
      (filter_id, destination_id, max_seconds, position) VALUES (?, ?, ?, ?)`,
          )
          .bind(id, limit.destination_id, limit.max_seconds, position),
      ),
    );
    await this.db.batch(statements);
    const saved = (await this.listSavedFilters()).find(
      (filter) => filter.id === id,
    );
    if (!saved) throw new NotFoundError("Filtre introuvable");
    return saved;
  }

  async listLocations(propertyId: string): Promise<PropertyLocation[]> {
    return (await this.getProperty(propertyId)).locations;
  }

  async assertLocationEvidence(
    propertyId: string,
    evidence: LocationEvidenceInput[],
  ): Promise<void> {
    const tables = {
      listing: "property_urls",
      observation: "listing_observations",
      photo: "property_photos",
    } as const;
    for (const item of evidence) {
      const row = await this.db
        .prepare(
          `SELECT id FROM ${tables[item.type]} WHERE id = ? AND property_id = ?`,
        )
        .bind(item.reference, propertyId)
        .first<Row>();
      if (!row) {
        throw new ValidationError(
          "Chaque preuve doit être explicitement associée au bien",
          { type: item.type },
        );
      }
    }
  }

  async addPhoto(
    propertyId: string,
    input: PhotoCreateInput,
    options: {
      author?: Author;
      idempotencyKey?: string;
      requestHash?: string;
      setAsCover?: boolean;
    } = {},
  ): Promise<PropertyDetail> {
    await this.propertyRow(propertyId);
    if (input.url_id) {
      const listing = await this.db
        .prepare(
          "SELECT id FROM property_urls WHERE id = ? AND property_id = ?",
        )
        .bind(input.url_id, propertyId)
        .first<Row>();
      if (!listing)
        throw new ValidationError(
          "L’annonce de la photo n’appartient pas au bien",
        );
    }
    if (input.detection_id) {
      const detection = await this.db
        .prepare(
          "SELECT property_id, response_json FROM listing_photo_detections WHERE id = ?",
        )
        .bind(input.detection_id)
        .first<Row>();
      if (!detection || asString(detection.property_id) !== propertyId) {
        throw new ValidationError(
          "La détection de photos n’appartient pas à ce bien",
        );
      }
      const result = parseJson<{ candidates?: Array<{ url?: unknown }> }>(
        detection.response_json,
        {},
      );
      if (
        !result.candidates?.some((candidate) => candidate.url === input.url)
      ) {
        throw new ValidationError(
          "L’URL ne figure pas parmi les candidats de la détection",
        );
      }
    }
    const duplicate = await this.db
      .prepare(
        "SELECT id FROM property_photos WHERE property_id = ? AND url = ?",
      )
      .bind(propertyId, input.url)
      .first<Row>();
    if (duplicate) throw new ConflictError("Cette photo est déjà associée");
    const id = crypto.randomUUID();
    const timestamp = now();
    const statements: D1PreparedStatement[] = [];
    if (options.idempotencyKey && options.requestHash) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO idempotency_keys (key, request_hash, response_json, created_at)
            SELECT ?, ?, '{}', ? WHERE EXISTS (
              SELECT 1 FROM properties WHERE id = ? AND version = ?
            )`,
          )
          .bind(
            options.idempotencyKey,
            options.requestHash,
            timestamp,
            propertyId,
            input.version,
          ),
      );
    }
    statements.push(
      this.db
        .prepare(
          `INSERT INTO property_photos (
            id, property_id, author, url_id, detection_id, url, position, caption, created_at
          ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
          WHERE EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)`,
        )
        .bind(
          id,
          propertyId,
          options.author ?? "user",
          input.url_id,
          input.detection_id ?? null,
          input.url,
          input.position,
          input.caption,
          timestamp,
          propertyId,
          input.version,
        ),
    );
    if (options.setAsCover) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO property_photo_selection (property_id, photo_id, selected_at)
            SELECT ?, ?, ? WHERE EXISTS (
              SELECT 1 FROM properties WHERE id = ? AND version = ?
            )
            ON CONFLICT(property_id) DO UPDATE SET
              photo_id = excluded.photo_id,
              selected_at = excluded.selected_at`,
          )
          .bind(propertyId, id, timestamp, propertyId, input.version),
      );
    }
    if (input.detection_id) {
      statements.push(
        this.db
          .prepare(
            `UPDATE listing_photo_detections
            SET confirmed_at = COALESCE(confirmed_at, ?),
              confirmed_by = COALESCE(confirmed_by, ?)
            WHERE id = ? AND property_id = ?`,
          )
          .bind(
            timestamp,
            options.author ?? "user",
            input.detection_id,
            propertyId,
          ),
      );
    }
    statements.push(
      bumpDataVersion(this.db, { id: propertyId, version: input.version }),
      this.db
        .prepare(
          "UPDATE properties SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
        )
        .bind(timestamp, propertyId, input.version),
    );
    try {
      const results = await this.db.batch(statements);
      if (results[results.length - 1]?.meta.changes !== 1)
        throw new ConflictError("La version du bien a changé");
    } catch (error) {
      if (error instanceof ConflictError) throw error;
      throw new ConflictError("Cette photo est déjà associée");
    }
    return this.getProperty(propertyId);
  }

  async selectPhoto(
    propertyId: string,
    input: PhotoSelectionInput,
  ): Promise<PropertyDetail> {
    const existing = await this.getProperty(propertyId);
    if (existing.version !== input.version) {
      throw new ConflictError("La version du bien a changé", {
        expected_version: input.version,
        actual_version: existing.version,
      });
    }
    const photo = await this.db
      .prepare(
        "SELECT id FROM property_photos WHERE id = ? AND property_id = ?",
      )
      .bind(input.photo_id, propertyId)
      .first<Row>();
    if (!photo) {
      throw new ValidationError("La photo n’appartient pas à ce bien", {
        photo_id: input.photo_id,
      });
    }
    if (existing.cover_photo?.id === input.photo_id) return existing;
    const timestamp = now();
    const results = await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO property_photo_selection (property_id, photo_id, selected_at)
          SELECT ?, ?, ? WHERE EXISTS (
            SELECT 1 FROM properties WHERE id = ? AND version = ?
          )
          ON CONFLICT(property_id) DO UPDATE SET
            photo_id = excluded.photo_id,
            selected_at = excluded.selected_at`,
        )
        .bind(propertyId, input.photo_id, timestamp, propertyId, input.version),
      bumpDataVersion(this.db, { id: propertyId, version: input.version }),
      this.db
        .prepare(
          "UPDATE properties SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
        )
        .bind(timestamp, propertyId, input.version),
    ]);
    if (results[results.length - 1]?.meta.changes !== 1) {
      throw new ConflictError("La version du bien a changé", {
        expected_version: input.version,
        actual_version: existing.version,
      });
    }
    return this.getProperty(propertyId);
  }

  private async locationStatements(
    propertyId: string,
    input: UserLocationInput | AgentLocationInput,
    author: Author,
    id: string,
    timestamp: string,
  ): Promise<{
    statements: D1PreparedStatement[];
    status: LocationStatus;
  }> {
    const property = await this.getProperty(propertyId);
    if (property.version !== input.version)
      throw new ConflictError("La version du bien a changé");
    const isUser = author === "user";
    const userInput = input as UserLocationInput;
    const requestedRadius = input.uncertainty_radius_m ?? null;
    const status: LocationStatus = isUser ? "current" : "proposed";
    if (status === "current" && requestedRadius === null)
      throw new ValidationError("Une localisation courante exige un rayon");
    if (!isUser && requestedRadius !== null && requestedRadius <= 0) {
      throw new ValidationError(
        "Un rayon agent non nul doit être strictement positif",
      );
    }
    const verified = isUser ? userInput.verified_by_user : false;
    if (requestedRadius === 0 && (!verified || input.precision !== "manual")) {
      throw new ValidationError(
        "Un rayon nul exige une localisation manuelle vérifiée explicitement",
      );
    }
    await this.assertLocationEvidence(propertyId, input.evidence);
    const guard =
      "EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)";
    const statements: D1PreparedStatement[] = [];
    if (status === "current") {
      statements.push(
        this.db
          .prepare(
            `UPDATE property_locations SET status = 'historical' WHERE property_id = ? AND status = 'current' AND ${guard}`,
          )
          .bind(propertyId, propertyId, input.version),
        this.db
          .prepare(
            `UPDATE property_locations SET status = 'rejected', reviewed_at = ?, review_note = 'superseded_by_user'
            WHERE property_id = ? AND status = 'proposed' AND ${guard}`,
          )
          .bind(timestamp, propertyId, propertyId, input.version),
      );
    }
    statements.push(
      this.db
        .prepare(
          `INSERT INTO property_locations (
            id, property_id, normalized_address, latitude, longitude, uncertainty_radius_m, precision,
            source, source_reference, reason, status, reported_confidence, validated_confidence,
            verified_by_user, author, created_at, reviewed_at, review_note
          ) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL
          WHERE EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)`,
        )
        .bind(
          id,
          propertyId,
          input.normalized_address,
          input.latitude,
          input.longitude,
          requestedRadius,
          input.precision,
          isUser ? "user" : input.source,
          input.source_reference ?? null,
          input.reason,
          status,
          input.reported_confidence ?? null,
          isUser ? (userInput.validated_confidence ?? null) : null,
          verified ? 1 : 0,
          author,
          timestamp,
          propertyId,
          input.version,
        ),
    );
    for (const evidence of input.evidence) {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO property_location_evidence (
              location_id, evidence_type, reference, detail, created_at
            ) SELECT ?, ?, ?, ?, ?
            WHERE EXISTS (
              SELECT 1 FROM property_locations l
              JOIN properties p ON p.id = l.property_id
              WHERE l.id = ? AND p.id = ? AND p.version = ?
            )`,
          )
          .bind(
            id,
            evidence.type,
            evidence.reference,
            evidence.detail,
            timestamp,
            id,
            propertyId,
            input.version,
          ),
      );
    }
    statements.push(
      bumpDataVersion(this.db, { id: propertyId, version: input.version }),
      this.db
        .prepare(
          "UPDATE properties SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
        )
        .bind(timestamp, propertyId, input.version),
    );
    return { statements, status };
  }

  async addLocation(
    propertyId: string,
    input: UserLocationInput | AgentLocationInput,
    author: Author,
  ): Promise<PropertyDetail> {
    const id = crypto.randomUUID();
    const { statements } = await this.locationStatements(
      propertyId,
      input,
      author,
      id,
      now(),
    );
    const results = await this.db.batch(statements);
    if (results[results.length - 1]?.meta.changes !== 1)
      throw new ConflictError("La version du bien a changé");
    return this.getProperty(propertyId);
  }

  async addAddressEnrichmentProposal(
    propertyId: string,
    input: AgentLocationInput,
    idempotencyKey: string,
    requestHash: string,
  ): Promise<{ property: PropertyDetail; locationId: string }> {
    const id = crypto.randomUUID();
    const timestamp = now();
    const { statements } = await this.locationStatements(
      propertyId,
      input,
      "agent",
      id,
      timestamp,
    );
    const versionStatements = statements.splice(-2);
    statements.push(
      this.db
        .prepare(
          `INSERT INTO address_enrichment_proposals (
            property_id, location_id, idempotency_key, request_hash, created_at
          ) SELECT ?, ?, ?, ?, ?
          WHERE EXISTS (
            SELECT 1 FROM property_locations WHERE id = ? AND status = 'proposed'
          )`,
        )
        .bind(propertyId, id, idempotencyKey, requestHash, timestamp, id),
      ...versionStatements,
    );
    const results = await this.db.batch(statements);
    if (results[results.length - 1]?.meta.changes !== 1)
      throw new ConflictError("La version du bien a changé");
    return { property: await this.getProperty(propertyId), locationId: id };
  }

  async reviewLocation(
    locationId: string,
    input: LocationReviewInput,
  ): Promise<PropertyDetail> {
    const row = await requireRow(
      this.db,
      "SELECT * FROM property_locations WHERE id = ?",
      [locationId],
    );
    const proposal = this.mapLocation(row);
    if (proposal.status !== "proposed")
      throw new ValidationError("Seule une proposition peut être revue");
    const propertyId = proposal.property_id;
    const timestamp = now();
    const guard =
      "EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)";
    const statements: D1PreparedStatement[] = [];
    let reviewStatementIndex = 0;
    if (input.action === "accept") {
      const radius =
        input.uncertainty_radius_m ?? proposal.uncertainty_radius_m;
      if (radius === null)
        throw new ValidationError(
          "Le rayon doit être renseigné avant acceptation",
        );
      if (
        radius === 0 &&
        (!input.verified_by_user || proposal.precision !== "manual")
      ) {
        throw new ValidationError(
          "Un rayon nul exige une confirmation manuelle explicite",
        );
      }
      statements.push(
        this.db
          .prepare(
            `UPDATE property_locations SET status = 'historical' WHERE property_id = ? AND status = 'current' AND ${guard}`,
          )
          .bind(propertyId, propertyId, input.version),
      );
      reviewStatementIndex = statements.length;
      statements.push(
        this.db
          .prepare(
            `UPDATE property_locations SET status = 'current', uncertainty_radius_m = ?, validated_confidence = ?,
            verified_by_user = ?, reviewed_at = ?, review_note = ?
            WHERE id = ? AND status = 'proposed' AND ${guard}`,
          )
          .bind(
            radius,
            input.validated_confidence ?? null,
            input.verified_by_user ? 1 : 0,
            timestamp,
            input.review_note ?? null,
            locationId,
            propertyId,
            input.version,
          ),
      );
    } else if (input.action === "modify") {
      const radius =
        input.uncertainty_radius_m === undefined
          ? proposal.uncertainty_radius_m
          : input.uncertainty_radius_m;
      if (radius === null || radius <= 0) {
        throw new ValidationError(
          "Une correction incertaine conserve un rayon strictement positif",
        );
      }
      statements.push(
        this.db
          .prepare(
            `UPDATE property_locations SET normalized_address = ?, latitude = ?, longitude = ?,
            uncertainty_radius_m = ?, precision = ?, source_reference = ?, reason = ?,
            reported_confidence = ?, validated_confidence = NULL, verified_by_user = 0,
            reviewed_at = ?, review_note = ?
            WHERE id = ? AND status = 'proposed' AND ${guard}`,
          )
          .bind(
            input.normalized_address ?? proposal.normalized_address,
            input.latitude ?? proposal.latitude,
            input.longitude ?? proposal.longitude,
            radius,
            input.precision ?? proposal.precision,
            input.source_reference === undefined
              ? proposal.source_reference
              : input.source_reference,
            input.reason ?? proposal.reason,
            input.reported_confidence === undefined
              ? proposal.reported_confidence
              : input.reported_confidence,
            timestamp,
            input.review_note ?? "corrected_by_user",
            locationId,
            propertyId,
            input.version,
          ),
      );
    } else {
      statements.push(
        this.db
          .prepare(
            `UPDATE property_locations SET status = 'rejected', reviewed_at = ?, review_note = ?
            WHERE id = ? AND status = 'proposed' AND ${guard}`,
          )
          .bind(
            timestamp,
            input.review_note ?? null,
            locationId,
            propertyId,
            input.version,
          ),
      );
    }
    statements.push(
      bumpDataVersion(this.db, { id: propertyId, version: input.version }),
      this.db
        .prepare(
          "UPDATE properties SET version = version + 1, updated_at = ? WHERE id = ? AND version = ?",
        )
        .bind(timestamp, propertyId, input.version),
    );
    const results = await this.db.batch(statements);
    if (
      results[reviewStatementIndex]?.meta.changes !== 1 ||
      results[results.length - 1]?.meta.changes !== 1
    )
      throw new ConflictError("La proposition ou la version du bien a changé");
    return this.getProperty(propertyId);
  }

  private async enqueuePair(
    locationId: string,
    destination: Destination,
    contextKey: string,
  ): Promise<TravelJob | null> {
    if (
      !destination.active ||
      destination.latitude === null ||
      destination.longitude === null
    )
      return null;
    const location = await this.db
      .prepare(
        "SELECT id FROM property_locations WHERE id = ? AND status = 'current'",
      )
      .bind(locationId)
      .first<Row>();
    if (!location) return null;
    const requestedAt = travelRequestedAt(contextKey, new Date());
    const existing = await this.db
      .prepare(
        `SELECT * FROM travel_jobs WHERE location_id = ? AND destination_id = ?
      AND destination_version = ? AND context_key = ? AND provider_key = ?
      AND status IN ('pending', 'sent', 'running')
      ORDER BY created_at DESC LIMIT 1`,
      )
      .bind(
        locationId,
        destination.id,
        destination.version,
        contextKey,
        this.providerKey,
      )
      .first<Row>();
    if (existing) {
      const job = this.mapTravelJob(existing);
      if (
        contextKey !== DEFAULT_TRAVEL_CONTEXT ||
        job.requested_at === requestedAt
      ) {
        return job;
      }
    }
    const validModes = await this.getValidTravelModes(
      locationId,
      destination.id,
      destination.version,
      contextKey,
    );
    if (validModes.has("walk") && validModes.has("transit")) return null;
    const job: TravelJob = {
      id: crypto.randomUUID(),
      location_id: locationId,
      destination_id: destination.id,
      destination_version: destination.version,
      context_key: contextKey,
      provider_key: this.providerKey,
      status: "pending",
      attempts: 0,
      last_error: null,
      created_at: now(),
      updated_at: now(),
      sent_at: null,
      requested_at: requestedAt,
    };
    await this.db
      .prepare(
        `INSERT INTO travel_jobs
      (id, location_id, destination_id, destination_version, context_key, provider_key, status, attempts, created_at, updated_at, requested_at)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', 0, ?, ?, ?)`,
      )
      .bind(
        job.id,
        locationId,
        destination.id,
        destination.version,
        contextKey,
        this.providerKey,
        job.created_at,
        job.updated_at,
        requestedAt,
      )
      .run();
    await this.sendTravelJob(job);
    return this.mapTravelJob(
      await requireRow(this.db, "SELECT * FROM travel_jobs WHERE id = ?", [
        job.id,
      ]),
    );
  }

  private async getValidTravelModes(
    locationId: string,
    destinationId: string,
    destinationVersion: number,
    contextKey: string,
  ): Promise<Set<TravelMode>> {
    const rows = await this.db
      .prepare(
        `SELECT mode, estimation_json FROM travel_estimations
      WHERE location_id = ? AND destination_id = ? AND destination_version = ?
        AND context_key = ? AND provider_key = ? AND status = 'ok'
        AND duration_seconds IS NOT NULL AND expires_at > ?`,
      )
      .bind(
        locationId,
        destinationId,
        destinationVersion,
        contextKey,
        this.providerKey,
        now(),
      )
      .all<Row>();
    const at = new Date();
    return new Set(
      (rows.results ?? []).flatMap((row) => {
        const estimation = parseJson<TravelEstimation | undefined>(
          row.estimation_json,
          undefined,
        );
        return estimationMatchesTravelContext(
          estimation,
          contextKey,
          this.versions,
          at,
        )
          ? [asString(row.mode) as TravelMode]
          : [];
      }),
    );
  }

  async getValidTravelResult(
    message: TravelQueueMessage,
    mode: TravelMode,
  ): Promise<TravelResult | null> {
    const row = await this.db
      .prepare(
        `SELECT * FROM travel_estimations
      WHERE location_id = ? AND destination_id = ? AND destination_version = ?
        AND context_key = ? AND provider_key = ? AND mode = ? AND status = 'ok'
        AND duration_seconds IS NOT NULL AND expires_at > ?`,
      )
      .bind(
        message.location_id,
        message.destination_id,
        message.destination_version,
        message.context_key,
        message.provider_key ?? this.providerKey,
        mode,
        now(),
      )
      .first<Row>();
    if (!row) return null;
    const estimation = parseJson<TravelEstimation | undefined>(
      row.estimation_json,
      undefined,
    );
    if (
      !estimationMatchesTravelContext(
        estimation,
        message.context_key,
        this.versions,
        new Date(),
        message.requested_at,
      )
    ) {
      return null;
    }
    return {
      mode,
      status: "ok",
      duration_seconds: asNumber(row.duration_seconds),
      distance_m: asNullableNumber(row.distance_m),
      departure_at: asNullableString(row.departure_at),
      arrival_at: asNullableString(row.arrival_at),
      error_message: null,
      estimation,
    };
  }

  private async sendTravelJob(job: TravelJob): Promise<void> {
    if (!this.queue) return;
    try {
      await this.queue.send({ ...job });
      await this.db
        .prepare(
          "UPDATE travel_jobs SET status = 'sent', sent_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'",
        )
        .bind(now(), now(), job.id)
        .run();
    } catch {
      await this.db
        .prepare(
          "UPDATE travel_jobs SET last_error = 'File indisponible', updated_at = ? WHERE id = ?",
        )
        .bind(now(), job.id)
        .run();
    }
  }

  async recomputeTravel(
    contextKey = DEFAULT_TRAVEL_CONTEXT,
  ): Promise<TravelJob[]> {
    const locations = await this.db
      .prepare("SELECT id FROM property_locations WHERE status = 'current'")
      .all<Row>();
    const destinations = await this.listDestinations();
    for (const location of locations.results ?? []) {
      for (const destination of destinations)
        await this.enqueuePair(asString(location.id), destination, contextKey);
    }
    return this.listTravelJobs();
  }

  async reconcileTravelJobs(): Promise<void> {
    const stale = isoFromNow(-300);
    const jobs = await this.db
      .prepare(
        `SELECT * FROM travel_jobs WHERE status = 'pending'
      OR (status = 'sent' AND updated_at < ?) ORDER BY created_at LIMIT 100`,
      )
      .bind(stale)
      .all<Row>();
    for (const row of jobs.results ?? []) {
      const job = this.mapTravelJob(row);
      await this.db
        .prepare(
          "UPDATE travel_jobs SET status = 'pending', updated_at = ? WHERE id = ?",
        )
        .bind(now(), job.id)
        .run();
      await this.sendTravelJob({ ...job, status: "pending" });
    }
    await this.db
      .prepare("DELETE FROM geocode_cache WHERE expires_at <= ?")
      .bind(now())
      .run();
    await this.db
      .prepare("DELETE FROM sessions WHERE expires_at <= ?")
      .bind(now())
      .run();
  }

  private mapTravelJob(row: Row): TravelJob {
    return {
      id: asString(row.id),
      location_id: asString(row.location_id),
      destination_id: asString(row.destination_id),
      destination_version: asNumber(row.destination_version),
      context_key: asString(row.context_key),
      provider_key: asString(row.provider_key ?? this.providerKey),
      status: asString(row.status) as TravelJob["status"],
      attempts: asNumber(row.attempts),
      last_error: asNullableString(row.last_error),
      created_at: asString(row.created_at),
      updated_at: asString(row.updated_at),
      sent_at: asNullableString(row.sent_at),
      requested_at: asNullableString(row.requested_at),
    };
  }

  async listTravelJobs(): Promise<TravelJob[]> {
    const result = await this.db
      .prepare("SELECT * FROM travel_jobs ORDER BY created_at DESC LIMIT 200")
      .all<Row>();
    return (result.results ?? []).map((row) => this.mapTravelJob(row));
  }

  async markTravelJobRunning(
    jobId: string,
  ): Promise<TravelQueueMessage | null> {
    const row = await this.db
      .prepare("SELECT * FROM travel_jobs WHERE id = ?")
      .bind(jobId)
      .first<Row>();
    if (!row) return null;
    await this.db
      .prepare(
        "UPDATE travel_jobs SET status = 'running', attempts = attempts + 1, updated_at = ? WHERE id = ?",
      )
      .bind(now(), jobId)
      .run();
    return this.mapTravelJob(row);
  }

  async recordTravelResult(
    message: TravelQueueMessage,
    result: TravelResult,
    ttlSeconds: number,
  ): Promise<void> {
    const timestamp = now();
    const current = await this.db
      .prepare(
        `SELECT l.id FROM property_locations l
      JOIN destinations d ON d.id = ? AND d.version = ? AND d.active = 1
      WHERE l.id = ? AND l.status = 'current'`,
      )
      .bind(
        message.destination_id,
        message.destination_version,
        message.location_id,
      )
      .first<Row>();
    if (!current) {
      await this.db
        .prepare(
          "UPDATE travel_jobs SET status = 'done', last_error = 'Version obsolète', updated_at = ? WHERE id = ?",
        )
        .bind(timestamp, message.id)
        .run();
      return;
    }
    await this.db
      .prepare(
        `INSERT INTO travel_estimations (
      id, location_id, destination_id, destination_version, mode, context_key, provider_key, duration_seconds,
      distance_m, departure_at, arrival_at, status, error_message, error_code, estimation_json, fetched_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(location_id, destination_id, destination_version, mode, context_key, provider_key) DO UPDATE SET
      provider_key = excluded.provider_key, duration_seconds = excluded.duration_seconds,
      distance_m = excluded.distance_m, departure_at = excluded.departure_at,
      arrival_at = excluded.arrival_at, status = excluded.status,
      error_message = excluded.error_message, error_code = excluded.error_code,
      estimation_json = excluded.estimation_json, fetched_at = excluded.fetched_at,
      expires_at = excluded.expires_at`,
      )
      .bind(
        crypto.randomUUID(),
        message.location_id,
        message.destination_id,
        message.destination_version,
        result.mode,
        message.context_key,
        message.provider_key ?? this.providerKey,
        result.duration_seconds,
        result.distance_m,
        result.departure_at,
        result.arrival_at,
        result.status,
        result.error_message,
        result.error_code ?? null,
        result.estimation ? JSON.stringify(result.estimation) : null,
        timestamp,
        isoFromNow(cacheTtlSeconds(ttlSeconds)),
      )
      .run();
    await this.db
      .prepare(
        "UPDATE travel_jobs SET status = ?, last_error = ?, updated_at = ? WHERE id = ?",
      )
      .bind(
        result.status === "error" ? "failed" : "done",
        result.error_message
          ? `${result.error_code ? `${result.error_code} : ` : ""}${result.error_message}`
          : null,
        timestamp,
        message.id,
      )
      .run();
    await this.rebuildAggregate(message);
  }

  private async rebuildAggregate(message: TravelQueueMessage): Promise<void> {
    const rows = await this.db
      .prepare(
        `SELECT * FROM travel_estimations WHERE location_id = ? AND destination_id = ?
      AND destination_version = ? AND context_key = ? AND provider_key = ?
      ORDER BY fetched_at DESC`,
      )
      .bind(
        message.location_id,
        message.destination_id,
        message.destination_version,
        message.context_key,
        message.provider_key ?? this.providerKey,
      )
      .all<Row>();
    const latest = new Map<TravelMode, Row>();
    const at = new Date();
    const timestamp = at.toISOString();
    for (const row of rows.results ?? []) {
      const estimation = parseJson<TravelEstimation | undefined>(
        row.estimation_json,
        undefined,
      );
      if (
        !estimationMatchesTravelContext(
          estimation,
          message.context_key,
          this.versions,
          at,
          message.requested_at,
        )
      ) {
        continue;
      }
      const mode = asString(row.mode) as TravelMode;
      if (!latest.has(mode)) latest.set(mode, row);
    }
    const valid = [...latest.values()].filter(
      (row) =>
        row.status === "ok" &&
        asString(row.expires_at) > timestamp &&
        asNullableNumber(row.duration_seconds) !== null,
    );
    valid.sort(
      (left, right) =>
        asNumber(left.duration_seconds) - asNumber(right.duration_seconds),
    );
    const best = valid[0];
    const location = await requireRow(
      this.db,
      "SELECT uncertainty_radius_m FROM property_locations WHERE id = ?",
      [message.location_id],
    );
    const radius = asNullableNumber(location.uncertainty_radius_m);
    await this.db
      .prepare(
        `INSERT INTO travel_estimation_aggregates (
      location_id, destination_id, destination_version, context_key, provider_key, best_mode, duration_seconds,
      distance_m, partial, uncertainty_radius_m, approximate, threshold_seconds, threshold_passed, estimation_json, calculated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
    ON CONFLICT(location_id, destination_id, destination_version, context_key, provider_key) DO UPDATE SET
      provider_key = excluded.provider_key, best_mode = excluded.best_mode,
      duration_seconds = excluded.duration_seconds, distance_m = excluded.distance_m,
      partial = excluded.partial, uncertainty_radius_m = excluded.uncertainty_radius_m,
      approximate = excluded.approximate, threshold_seconds = NULL, threshold_passed = NULL,
      estimation_json = excluded.estimation_json, calculated_at = excluded.calculated_at`,
      )
      .bind(
        message.location_id,
        message.destination_id,
        message.destination_version,
        message.context_key,
        message.provider_key ?? this.providerKey,
        best ? asString(best.mode) : null,
        best ? asNumber(best.duration_seconds) : null,
        best ? asNullableNumber(best.distance_m) : null,
        valid.length === 1 ? 1 : 0,
        radius,
        radius !== null && radius > 0 ? 1 : 0,
        best?.estimation_json ?? null,
        now(),
      )
      .run();
    await bumpDataVersion(this.db).run();
  }

  async getCachedGeocode(queryKey: string): Promise<GeocodeResult[] | null> {
    const row = await this.db
      .prepare(
        "SELECT response_json FROM geocode_cache WHERE query_key = ? AND expires_at > ?",
      )
      .bind(queryKey, now())
      .first<Row>();
    return row ? parseJson<GeocodeResult[]>(row.response_json, []) : null;
  }

  async setCachedGeocode(
    queryKey: string,
    results: GeocodeResult[],
    ttlSeconds: number,
  ): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO geocode_cache (query_key, response_json, expires_at) VALUES (?, ?, ?)
      ON CONFLICT(query_key) DO UPDATE SET response_json = excluded.response_json, expires_at = excluded.expires_at`,
      )
      .bind(
        queryKey,
        JSON.stringify(results),
        isoFromNow(cacheTtlSeconds(ttlSeconds)),
      )
      .run();
  }
}
