import {
  DVF_ALGORITHM_VERSION,
  DVF_EXTRACTOR_VERSION,
  DVF_RESOURCE_CATALOG_VERSION,
  type DvfComparablesHistoryEntry,
  type DvfComparablesInput,
  type DvfComparablesResult,
  type DvfCacheState,
  type DvfRecomputeInput,
  type DvfScoringProfile,
  type DvfSourceStatus,
  type DvfWarning,
} from "../shared/dvf-comparables";
import type { Author, PropertyDetail } from "../shared/types";
import { hashText, parseJson, stableJson, type Row } from "./db";
import { ConflictError, DomainError } from "./errors";
import type { Repository } from "./repository";
import {
  resolveDvfSubject,
  scoreDvfComparables,
  type DvfRawRow,
  type DvfSourceRows,
  type DvfSubject,
} from "./dvf-scoring";

const DATASET_ID = "5cc1b94a634f4165e96436c1";
const DATASET_SLUG = "demandes-de-valeurs-foncieres-geolocalisees";
const DATA_GOUV_HOST = "www.data.gouv.fr";
const TABULAR_API_HOST = "tabular-api.data.gouv.fr";
const LOCK_SCOPE = "dvf-comparables-global";
const LOCK_TTL_MS = 5 * 60_000;
const CHUNK_TARGET_BYTES = 400_000;
const DEFAULT_MAX_EXTRACT_BYTES = 8_000_000;

const DVF_COLUMNS = [
  "id_mutation",
  "date_mutation",
  "numero_disposition",
  "nature_mutation",
  "valeur_fonciere",
  "adresse_numero",
  "adresse_suffixe",
  "adresse_nom_voie",
  "code_postal",
  "code_commune",
  "nom_commune",
  "id_parcelle",
  "ancien_id_parcelle",
  "nombre_lots",
  "code_type_local",
  "type_local",
  "surface_reelle_bati",
  "nombre_pieces_principales",
  "surface_terrain",
  "longitude",
  "latitude",
] as const;

const DVF_NUMERIC_COLUMNS = new Set([
  "valeur_fonciere",
  "adresse_numero",
  "nombre_lots",
  "code_type_local",
  "surface_reelle_bati",
  "nombre_pieces_principales",
  "surface_terrain",
  "longitude",
  "latitude",
]);

export interface DvfResourceDefinition {
  resource_id: string;
  title: string;
  period_start: string;
  period_end: string;
}

export const DVF_RESOURCES: DvfResourceDefinition[] = [
  {
    resource_id: "57ec266f-be5f-4daf-a9ce-b3af60391708",
    title: "DVF 2021 (2nd semestre)",
    period_start: "2021-07-01",
    period_end: "2021-12-31",
  },
  {
    resource_id: "8e32f824-9382-40b3-b0f5-3997aa4c4351",
    title: "DVF 2022",
    period_start: "2022-01-01",
    period_end: "2022-12-31",
  },
  {
    resource_id: "c7cc1608-2e27-4754-8f59-54391ef363c6",
    title: "DVF 2023",
    period_start: "2023-01-01",
    period_end: "2023-12-31",
  },
  {
    resource_id: "e7421d40-c719-459c-a942-38d3a0a23fdf",
    title: "DVF 2024",
    period_start: "2024-01-01",
    period_end: "2024-12-31",
  },
  {
    resource_id: "b3a0c6d2-2a5a-45a3-81a8-9e860caf5e14",
    title: "DVF 2025",
    period_start: "2025-01-01",
    period_end: "2025-12-31",
  },
  {
    resource_id: "4fa87df4-ac08-447f-8460-2daed16c2cfb",
    title: "DVF 2026 (1er semestre)",
    period_start: "2026-01-01",
    period_end: "2026-06-30",
  },
];

export interface DvfServiceOptions {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  extractTtlSeconds?: number;
  maxExtractBytes?: number;
  resources?: DvfResourceDefinition[];
}

interface ResourceMetadata {
  id?: unknown;
  title?: unknown;
  last_modified?: unknown;
  checksum?: { value?: unknown } | null;
}

interface DatasetMetadata {
  id?: unknown;
  resources?: unknown;
}

interface DiscoveredResource extends DvfResourceDefinition {
  delivery: string;
}

interface BoundingBox {
  min_latitude: number;
  max_latitude: number;
  min_longitude: number;
  max_longitude: number;
}

interface LoadedSources {
  rows: DvfSourceRows[];
  statuses: DvfSourceStatus[];
  warnings: DvfWarning[];
}

interface CachedCalculation {
  result: DvfComparablesResult;
  createdAt: string;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function sourcePageUrl(resourceId: string): string {
  return `https://${DATA_GOUV_HOST}/datasets/${DATASET_SLUG}/#/resources/${resourceId}`;
}

function datasetUrl(): string {
  return `https://${DATA_GOUV_HOST}/api/1/datasets/${DATASET_ID}/`;
}

function exportUrl(
  resourceId: string,
  box: BoundingBox,
  localType: 1 | 2,
  periodStart: string,
  today: string,
): string {
  const url = new URL(
    `https://${TABULAR_API_HOST}/api/resources/${resourceId}/data/csv/`,
  );
  const parameters: Record<string, string> = {
    columns: DVF_COLUMNS.join(","),
    code_type_local__exact: String(localType),
    nature_mutation__exact: "Vente",
    date_mutation__greater: periodStart,
    date_mutation__less: today,
    latitude__greater: String(box.min_latitude),
    latitude__less: String(box.max_latitude),
    longitude__greater: String(box.min_longitude),
    longitude__less: String(box.max_longitude),
  };
  for (const [key, value] of Object.entries(parameters)) {
    url.searchParams.set(key, value);
  }
  return url.toString();
}

function deliveryFor(metadata: ResourceMetadata, resourceId: string): string {
  if (metadata.id !== resourceId) {
    throw new DomainError(
      502,
      "dvf_invalid_response",
      "Les métadonnées DVF ne correspondent pas à la ressource demandée",
    );
  }
  const modified = asString(metadata.last_modified);
  const checksum = asString(metadata.checksum?.value);
  if (!modified && !checksum) {
    throw new DomainError(
      502,
      "dvf_invalid_response",
      "La livraison DVF ne contient ni date ni empreinte",
    );
  }
  return `${modified}:${checksum}`;
}

function discoverResources(
  dataset: DatasetMetadata,
  configured: DvfResourceDefinition[] | null,
  start: string,
  today: string,
): DiscoveredResource[] {
  if (dataset.id !== DATASET_ID || !Array.isArray(dataset.resources)) {
    throw new DomainError(
      502,
      "dvf_invalid_response",
      "Le catalogue DVF data.gouv.fr est invalide",
    );
  }
  const metadataRows = dataset.resources.filter(
    (row): row is ResourceMetadata =>
      Boolean(row) && typeof row === "object" && !Array.isArray(row),
  );
  const discovered: DiscoveredResource[] = [];
  if (configured) {
    for (const definition of configured) {
      const metadata = metadataRows.find(
        (row) => row.id === definition.resource_id,
      );
      if (!metadata) {
        throw new DomainError(
          502,
          "dvf_invalid_response",
          `La ressource DVF ${definition.resource_id} est absente du catalogue`,
        );
      }
      discovered.push({
        ...definition,
        title: asString(metadata.title) || definition.title,
        delivery: deliveryFor(metadata, definition.resource_id),
      });
    }
  } else {
    for (const metadata of metadataRows) {
      const resourceId = asString(metadata.id);
      const title = asString(metadata.title);
      const match = /^DVF (\d{4})(?: \((1er|2nd) semestre\))?$/.exec(title);
      if (!match || !/^[a-f0-9-]{36}$/.test(resourceId)) continue;
      const year = Number(match[1]);
      const semester = match[2];
      discovered.push({
        resource_id: resourceId,
        title,
        period_start: `${year}-${semester === "2nd" ? "07" : "01"}-01`,
        period_end:
          semester === "1er"
            ? `${year}-06-30`
            : semester === "2nd"
              ? `${year}-12-31`
              : `${year}-12-31`,
        delivery: deliveryFor(metadata, resourceId),
      });
    }
  }
  return Array.from(
    new Map(
      discovered
        .filter(
          (resource) =>
            resource.period_end >= start && resource.period_start <= today,
        )
        .map((resource) => [resource.resource_id, resource]),
    ).values(),
  ).sort(
    (left, right) =>
      left.period_start.localeCompare(right.period_start) ||
      left.resource_id.localeCompare(right.resource_id),
  );
}

export function assertDvfOfficialUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new DomainError(403, "dvf_url_blocked", "URL DVF invalide");
  }
  const validDataset =
    url.hostname === DATA_GOUV_HOST &&
    url.pathname === `/api/1/datasets/${DATASET_ID}/`;
  const validMetadata =
    url.hostname === DATA_GOUV_HOST &&
    new RegExp(`^/api/1/datasets/${DATASET_ID}/resources/[a-f0-9-]{36}/$`).test(
      url.pathname,
    );
  const validExport =
    url.hostname === TABULAR_API_HOST &&
    /^\/api\/resources\/[a-f0-9-]{36}\/data\/csv\/$/.test(url.pathname);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    (!validDataset && !validMetadata && !validExport)
  ) {
    throw new DomainError(
      403,
      "dvf_url_blocked",
      "Seuls les points d’accès officiels data.gouv.fr et TabularAPI sont autorisés",
      { hostname: url.hostname },
    );
  }
  return url;
}

function periodStart(now: Date, months: number): string {
  const value = new Date(now);
  value.setUTCMonth(value.getUTCMonth() - months);
  return value.toISOString().slice(0, 10);
}

function boundingBox(
  latitude: number,
  longitude: number,
  radiusM: number,
): BoundingBox {
  const grid = 0.01;
  const latitudeDelta = radiusM / 111_320;
  const longitudeDelta =
    radiusM / (111_320 * Math.max(0.1, Math.cos((latitude * Math.PI) / 180)));
  const fixed = (value: number) => Number(value.toFixed(6));
  return {
    min_latitude: fixed(
      Math.max(-90, Math.floor((latitude - latitudeDelta) / grid) * grid),
    ),
    max_latitude: fixed(
      Math.min(90, Math.ceil((latitude + latitudeDelta) / grid) * grid),
    ),
    min_longitude: fixed(
      Math.max(-180, Math.floor((longitude - longitudeDelta) / grid) * grid),
    ),
    max_longitude: fixed(
      Math.min(180, Math.ceil((longitude + longitudeDelta) / grid) * grid),
    ),
  };
}

async function mapLimit<T, R>(
  values: T[],
  limit: number,
  callback: (value: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(values.length);
  let nextIndex = 0;
  const workers = Array.from(
    { length: Math.min(limit, values.length) },
    async () => {
      while (nextIndex < values.length) {
        const index = nextIndex;
        nextIndex += 1;
        results[index] = await callback(values[index]!, index);
      }
    },
  );
  await Promise.all(workers);
  return results;
}

async function readLimitedText(
  response: Response,
  maximumBytes: number,
): Promise<string> {
  const declared = Number(response.headers.get("Content-Length") ?? 0);
  if (declared > maximumBytes) {
    throw new DomainError(
      502,
      "dvf_extract_too_large",
      "La réponse DVF dépasse la taille maximale autorisée",
      { maximum_bytes: maximumBytes },
    );
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maximumBytes) {
      await reader.cancel();
      throw new DomainError(
        502,
        "dvf_extract_too_large",
        "La réponse DVF dépasse la taille maximale autorisée",
        { maximum_bytes: maximumBytes },
      );
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

function parseRows(value: unknown): DvfRawRow[] {
  if (!Array.isArray(value)) {
    throw new DomainError(
      502,
      "dvf_invalid_response",
      "TabularAPI n’a pas renvoyé un tableau JSON",
    );
  }
  return value.filter(
    (row): row is DvfRawRow =>
      Boolean(row) && typeof row === "object" && !Array.isArray(row),
  );
}

function invalidCsv(): DomainError {
  return new DomainError(
    502,
    "dvf_invalid_response",
    "TabularAPI n’a pas renvoyé un CSV DVF valide",
  );
}

export function parseDvfCsv(text: string): DvfRawRow[] {
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  let closedQuote = false;
  let index = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (index < text.length) {
    const character = text[index]!;
    if (quoted) {
      if (character === '"') {
        if (text[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          quoted = false;
          closedQuote = true;
        }
      } else {
        field += character;
      }
      index += 1;
      continue;
    }
    if (
      closedQuote &&
      character !== "," &&
      character !== "\n" &&
      character !== "\r"
    ) {
      throw invalidCsv();
    }
    if (character === '"') {
      if (field.length > 0 || closedQuote) throw invalidCsv();
      quoted = true;
    } else if (character === ",") {
      record.push(field);
      field = "";
      closedQuote = false;
    } else if (character === "\n" || character === "\r") {
      record.push(field);
      records.push(record);
      record = [];
      field = "";
      closedQuote = false;
      if (character === "\r" && text[index + 1] === "\n") index += 1;
    } else {
      field += character;
    }
    index += 1;
  }
  if (quoted) throw invalidCsv();
  if (closedQuote || field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  const [header, ...rows] = records;
  if (
    !header ||
    header.length !== DVF_COLUMNS.length ||
    !DVF_COLUMNS.every((column, columnIndex) => header[columnIndex] === column)
  ) {
    throw invalidCsv();
  }
  return rows.map((values, rowIndex) => {
    if (values.length !== header.length) throw invalidCsv();
    const row: DvfRawRow = { __id: rowIndex + 1 };
    values.forEach((value, columnIndex) => {
      const column = DVF_COLUMNS[columnIndex]!;
      if (!DVF_NUMERIC_COLUMNS.has(column)) {
        row[column] = value === "" ? null : value;
        return;
      }
      const normalized = value.trim();
      if (!normalized) {
        row[column] = null;
        return;
      }
      const parsed = Number(normalized);
      row[column] = Number.isFinite(parsed) ? parsed : value;
    });
    return row;
  });
}

function chunkRows(rows: DvfRawRow[]): string[] {
  if (rows.length === 0) return [];
  const chunks: string[] = [];
  let current: DvfRawRow[] = [];
  let currentBytes = 2;
  for (const row of rows) {
    const rowBytes =
      new TextEncoder().encode(JSON.stringify(row)).byteLength + 1;
    if (rowBytes > CHUNK_TARGET_BYTES) {
      throw new DomainError(
        502,
        "dvf_extract_too_large",
        "Une ligne DVF est trop volumineuse pour le cache",
      );
    }
    if (current.length > 0 && currentBytes + rowBytes > CHUNK_TARGET_BYTES) {
      chunks.push(JSON.stringify(current));
      current = [];
      currentBytes = 2;
    }
    current.push(row);
    currentBytes += rowBytes;
  }
  if (current.length > 0) chunks.push(JSON.stringify(current));
  return chunks;
}

function sanitizedFetchErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return (message || "UnknownError")
    .replace(/https?:\/\/[^\s"'<>]+/gi, (candidate) => {
      try {
        const parsed = new URL(candidate);
        return `${parsed.origin}${parsed.pathname}`;
      } catch {
        return "[URL masquée]";
      }
    })
    .slice(0, 500);
}

function redirectHostname(response: Response, base: URL): string | null {
  const location = response.headers.get("Location");
  if (!location) return null;
  try {
    return new URL(location, base).hostname;
  } catch {
    return null;
  }
}

export class DvfComparableService {
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => Date;
  private readonly timeoutMs: number;
  private readonly extractTtlSeconds: number;
  private readonly maxExtractBytes: number;
  private readonly resources: DvfResourceDefinition[] | null;

  constructor(
    private readonly db: D1Database,
    private readonly repository: Repository,
    options: DvfServiceOptions = {},
  ) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.now = options.now ?? (() => new Date());
    this.timeoutMs = Math.min(
      30_000,
      Math.max(1_000, options.timeoutMs ?? 10_000),
    );
    this.extractTtlSeconds = Math.min(
      30 * 24 * 60 * 60,
      Math.max(60, options.extractTtlSeconds ?? 7 * 24 * 60 * 60),
    );
    this.maxExtractBytes = options.maxExtractBytes ?? DEFAULT_MAX_EXTRACT_BYTES;
    this.resources = options.resources ?? null;
  }

  async get(
    input: DvfComparablesInput,
    author: Author = "user",
  ): Promise<DvfComparablesResult> {
    const property = await this.repository.getProperty(input.propertyId);
    const prepared = await this.prepare(property, input);
    const cached = await this.findCached(prepared.cacheKey);
    if (cached && this.isResultFresh(cached.createdAt)) {
      return this.asCacheHit(cached.result);
    }
    return this.calculate(
      property,
      input,
      prepared.subject,
      prepared.subjectWarnings,
      prepared.inputHash,
      prepared.cacheKey,
      author,
      false,
      false,
      null,
    );
  }

  async recompute(
    input: DvfRecomputeInput,
    author: Author = "user",
  ): Promise<DvfComparablesResult> {
    const property = await this.repository.getProperty(input.propertyId);
    if (property.version !== input.version) {
      throw new ConflictError(
        "La version du bien a changé ; relire le bien avant de recalculer",
        { expected: input.version, actual: property.version },
      );
    }
    const prepared = await this.prepare(property, input);
    const requestHash = await hashText(
      stableJson({
        property_id: input.propertyId,
        version: input.version,
        input_hash: prepared.inputHash,
        limit: input.limit,
        profile: input.profile,
        refresh_extract: input.refreshExtract,
        algorithm_version: DVF_ALGORITHM_VERSION,
      }),
    );
    const existing = await this.findIdempotent(
      input.idempotencyKey,
      requestHash,
    );
    if (existing) return this.asIdempotentReplay(existing);
    return this.calculate(
      property,
      input,
      prepared.subject,
      prepared.subjectWarnings,
      prepared.inputHash,
      prepared.cacheKey,
      author,
      true,
      input.refreshExtract,
      { key: input.idempotencyKey, requestHash },
    );
  }

  async listHistory(propertyId: string): Promise<DvfComparablesHistoryEntry[]> {
    const rows = await this.db
      .prepare(
        `SELECT id, property_id, property_version, result_json, author, created_at
         FROM dvf_comparable_calculations
         WHERE property_id = ?
         ORDER BY created_at DESC, rowid DESC LIMIT 20`,
      )
      .bind(propertyId)
      .all<Row>();
    return (rows.results ?? []).map((row) => {
      const result = parseJson<DvfComparablesResult>(
        row.result_json,
        null as unknown as DvfComparablesResult,
      );
      return {
        id: String(row.id),
        property_id: String(row.property_id),
        property_version: Number(row.property_version),
        calculated_at: String(row.created_at),
        algorithm_version: result.algorithm_version,
        comparable_count: result.comparables.length,
        confidence_level: result.confidence.level,
        cache_state: result.cache_state,
        author: row.author === "agent" ? "agent" : "user",
      };
    });
  }

  private async prepare(
    property: PropertyDetail,
    input: DvfComparablesInput,
  ): Promise<{
    subject: DvfSubject;
    subjectWarnings: DvfWarning[];
    inputHash: string;
    cacheKey: string;
  }> {
    const { subject, warnings } = resolveDvfSubject(property, input.profile);
    const inputHash = await hashText(
      stableJson({
        property_id: property.id,
        property_version: property.version,
        address_label: property.address_label,
        price_eur: property.price_eur,
        surface_m2: property.surface_m2,
        bedrooms: property.bedrooms,
        bedrooms_status: property.bedrooms_status,
        location: property.location
          ? {
              id: property.location.id,
              address: property.location.normalized_address,
              latitude: property.location.latitude,
              longitude: property.location.longitude,
              uncertainty_radius_m: property.location.uncertainty_radius_m,
              precision: property.location.precision,
            }
          : null,
        metadata: property.metadata
          .map((item) => [item.definition_key, item.value])
          .sort(([left], [right]) => String(left).localeCompare(String(right))),
        resolved_local_type: subject.localType,
        resolved_rooms: subject.rooms,
      }),
    );
    const cacheKey = await hashText(
      stableJson({
        input_hash: inputHash,
        limit: input.limit,
        profile: input.profile,
        algorithm_version: DVF_ALGORITHM_VERSION,
        extractor_version: DVF_EXTRACTOR_VERSION,
        resource_catalog_version: DVF_RESOURCE_CATALOG_VERSION,
        resource_ids: (this.resources ?? DVF_RESOURCES).map(
          (resource) => resource.resource_id,
        ),
      }),
    );
    return { subject, subjectWarnings: warnings, inputHash, cacheKey };
  }

  private isResultFresh(createdAt: string): boolean {
    return (
      Date.parse(createdAt) + this.extractTtlSeconds * 1000 >
      this.now().getTime()
    );
  }

  private asCacheHit(result: DvfComparablesResult): DvfComparablesResult {
    return { ...result, cache_hit: true, cache_state: "hit", replayed: false };
  }

  private asIdempotentReplay(
    result: DvfComparablesResult,
  ): DvfComparablesResult {
    return {
      ...result,
      cache_hit: true,
      cache_state: "idempotent_replay",
      replayed: true,
    };
  }

  private async findCached(
    cacheKey: string,
  ): Promise<CachedCalculation | null> {
    const row = await this.db
      .prepare(
        `SELECT result_json, created_at FROM dvf_comparable_calculations
         WHERE cache_key = ? ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      )
      .bind(cacheKey)
      .first<Row>();
    if (!row) return null;
    const result = parseJson<DvfComparablesResult | null>(
      row.result_json,
      null,
    );
    return result ? { result, createdAt: String(row.created_at) } : null;
  }

  private async findIdempotent(
    key: string,
    requestHash: string,
  ): Promise<DvfComparablesResult | null> {
    const row = await this.db
      .prepare(
        `SELECT request_hash, result_json FROM dvf_comparable_calculations
         WHERE idempotency_key = ?`,
      )
      .bind(key)
      .first<Row>();
    if (!row) return null;
    if (row.request_hash !== requestHash) {
      throw new ConflictError(
        "Clé d’idempotence déjà utilisée avec une autre demande DVF",
      );
    }
    return parseJson<DvfComparablesResult | null>(row.result_json, null);
  }

  private async calculate(
    property: PropertyDetail,
    input: DvfComparablesInput,
    subject: DvfSubject,
    subjectWarnings: DvfWarning[],
    inputHash: string,
    cacheKey: string,
    author: Author,
    force: boolean,
    refreshExtract: boolean,
    idempotency: { key: string; requestHash: string } | null,
  ): Promise<DvfComparablesResult> {
    const owner = crypto.randomUUID();
    await this.acquireLock(owner);
    try {
      if (!force) {
        const cached = await this.findCached(cacheKey);
        if (cached && this.isResultFresh(cached.createdAt)) {
          return this.asCacheHit(cached.result);
        }
      }
      if (idempotency) {
        const existing = await this.findIdempotent(
          idempotency.key,
          idempotency.requestHash,
        );
        if (existing) return this.asIdempotentReplay(existing);
      }
      const loaded = await this.loadSources(
        subject,
        input.profile,
        refreshExtract,
      );
      const scoring = scoreDvfComparables(
        subject,
        input.profile,
        loaded.rows,
        input.limit,
        this.now(),
      );
      const calculatedAt = this.now().toISOString();
      const cacheState: DvfCacheState = refreshExtract
        ? "extract_refreshed"
        : force
          ? "recalculated"
          : "miss";
      const fetchedDates = loaded.statuses
        .map((source) => source.fetched_at)
        .filter((value): value is string => Boolean(value))
        .sort();
      const result: DvfComparablesResult = {
        property_id: property.id,
        property_version: property.version,
        input_hash: inputHash,
        algorithm_version: DVF_ALGORITHM_VERSION,
        extractor_version: DVF_EXTRACTOR_VERSION,
        resource_catalog_version: DVF_RESOURCE_CATALOG_VERSION,
        calculated_at: calculatedAt,
        extract_refreshed_at: fetchedDates.at(-1) ?? null,
        cache_hit: false,
        cache_state: cacheState,
        replayed: false,
        limit: input.limit,
        profile: input.profile,
        comparables: scoring.comparables,
        warnings: [...subjectWarnings, ...loaded.warnings, ...scoring.warnings],
        confidence: scoring.confidence,
        sources: loaded.statuses,
        attribution:
          "DGFiP / data.gouv.fr — Demandes de valeurs foncières géolocalisées, Licence Ouverte 2.0",
      };
      await this.db
        .prepare(
          `INSERT INTO dvf_comparable_calculations
           (id, property_id, property_version, cache_key, request_hash, idempotency_key, profile_json, result_json, author, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          crypto.randomUUID(),
          property.id,
          property.version,
          cacheKey,
          idempotency?.requestHash ?? inputHash,
          idempotency?.key ?? null,
          JSON.stringify(input.profile),
          JSON.stringify(result),
          author,
          calculatedAt,
        )
        .run();
      return result;
    } finally {
      await this.db
        .prepare(
          "DELETE FROM dvf_comparable_locks WHERE scope_key = ? AND owner = ?",
        )
        .bind(LOCK_SCOPE, owner)
        .run();
    }
  }

  private async acquireLock(owner: string): Promise<void> {
    const timestamp = this.now().toISOString();
    const expiresAt = new Date(
      this.now().getTime() + LOCK_TTL_MS,
    ).toISOString();
    await this.db
      .prepare(
        `INSERT INTO dvf_comparable_locks (scope_key, owner, expires_at)
         VALUES (?, ?, ?)
         ON CONFLICT(scope_key) DO UPDATE SET
           owner = excluded.owner,
           expires_at = excluded.expires_at
         WHERE dvf_comparable_locks.expires_at <= ?`,
      )
      .bind(LOCK_SCOPE, owner, expiresAt, timestamp)
      .run();
    const row = await this.db
      .prepare("SELECT owner FROM dvf_comparable_locks WHERE scope_key = ?")
      .bind(LOCK_SCOPE)
      .first<Row>();
    if (row?.owner !== owner) {
      throw new DomainError(
        429,
        "dvf_calculation_in_progress",
        "Un calcul DVF est déjà en cours ; réessayer dans quelques instants",
        { retry_after: Math.ceil(LOCK_TTL_MS / 1000) },
      );
    }
  }

  private async loadSources(
    subject: DvfSubject,
    profile: DvfScoringProfile,
    refreshExtract: boolean,
  ): Promise<LoadedSources> {
    const current = this.now();
    const today = current.toISOString().slice(0, 10);
    const start = periodStart(current, profile.period_months);
    const dataset = await this.fetchJson<DatasetMetadata>(
      datasetUrl(),
      2_000_000,
    );
    const resources = discoverResources(dataset, this.resources, start, today);
    if (resources.length === 0) {
      throw new DomainError(
        422,
        "dvf_period_unavailable",
        "Aucune ressource DVF du catalogue ne couvre la période demandée",
      );
    }
    const box = boundingBox(
      subject.location.latitude,
      subject.location.longitude,
      profile.max_distance_m,
    );
    const warnings: DvfWarning[] = [];
    let firstError: unknown = null;
    const loaded = await mapLimit(resources, 2, async (resource) => {
      const pageUrl = sourcePageUrl(resource.resource_id);
      try {
        const { delivery, title } = resource;
        const url = exportUrl(
          resource.resource_id,
          box,
          subject.localType,
          start,
          today,
        );
        const filters = {
          zone: box,
          local_type: subject.localType,
          nature_mutation: "Vente",
          period_start: start,
          period_end: today,
          columns: DVF_COLUMNS,
        };
        const cacheKey = await hashText(
          stableJson({
            resource_id: resource.resource_id,
            delivery,
            zone: box,
            filters,
            extractor_version: DVF_EXTRACTOR_VERSION,
          }),
        );
        const cached = await this.db
          .prepare("SELECT * FROM dvf_extracts WHERE cache_key = ?")
          .bind(cacheKey)
          .first<Row>();
        let rows: DvfRawRow[];
        let extractCacheHit = false;
        let fetchedAt = this.now().toISOString();
        if (
          cached &&
          !refreshExtract &&
          Date.parse(String(cached.expires_at)) > this.now().getTime()
        ) {
          const chunks = await this.db
            .prepare(
              `SELECT rows_json FROM dvf_extract_chunks
               WHERE cache_key = ? ORDER BY chunk_index`,
            )
            .bind(cacheKey)
            .all<Row>();
          if ((chunks.results ?? []).length === Number(cached.chunk_count)) {
            rows = (chunks.results ?? []).flatMap((chunk) =>
              parseRows(parseJson(chunk.rows_json, [])),
            );
            extractCacheHit = true;
            fetchedAt = String(cached.fetched_at);
            await this.db
              .prepare(
                "UPDATE dvf_extracts SET last_verified_at = ? WHERE cache_key = ?",
              )
              .bind(this.now().toISOString(), cacheKey)
              .run();
          } else {
            rows = await this.fetchExtract(url);
            await this.storeExtract(
              cached,
              cacheKey,
              resource,
              delivery,
              title,
              box,
              filters,
              url,
              rows,
            );
          }
        } else {
          rows = await this.fetchExtract(url);
          await this.storeExtract(
            cached,
            cacheKey,
            resource,
            delivery,
            title,
            box,
            filters,
            url,
            rows,
          );
        }
        const status: DvfSourceStatus = {
          resource_id: resource.resource_id,
          delivery,
          title,
          status: "ok",
          extract_cache_hit: extractCacheHit,
          row_count: rows.length,
          fetched_at: fetchedAt,
          source_url: pageUrl,
        };
        return {
          source: {
            resource_id: resource.resource_id,
            delivery,
            title,
            source_url: pageUrl,
            rows,
          },
          status,
        };
      } catch (error) {
        if (error instanceof DomainError && error.status === 429) throw error;
        firstError ??= error;
        const message =
          error instanceof Error ? error.message : "Erreur source";
        warnings.push({
          code: "dvf_source_error",
          message: `${resource.title} : ${message}`,
        });
        return {
          source: null,
          status: {
            resource_id: resource.resource_id,
            delivery: resource.delivery,
            title: resource.title,
            status: "error",
            extract_cache_hit: false,
            row_count: 0,
            fetched_at: null,
            source_url: pageUrl,
            error: message,
          } satisfies DvfSourceStatus,
        };
      }
    });
    const rows = loaded.flatMap((item) => (item.source ? [item.source] : []));
    if (rows.length === 0) {
      if (firstError) throw firstError;
      throw new DomainError(
        502,
        "dvf_source_unavailable",
        "Aucune source DVF n’est disponible",
      );
    }
    if (rows.length < resources.length) {
      warnings.push({
        code: "partial_source_failure",
        message: `${resources.length - rows.length} livraison(s) DVF n’ont pas pu être interrogées ; les résultats sont partiels.`,
      });
    }
    return {
      rows,
      statuses: loaded.map((item) => item.status),
      warnings: warnings.sort((left, right) =>
        `${left.code}:${left.message}`.localeCompare(
          `${right.code}:${right.message}`,
        ),
      ),
    };
  }

  private async storeExtract(
    cached: Row | null,
    cacheKey: string,
    resource: DvfResourceDefinition,
    delivery: string,
    title: string,
    box: BoundingBox,
    filters: unknown,
    url: string,
    rows: DvfRawRow[],
  ): Promise<void> {
    const timestamp = this.now().toISOString();
    const expiresAt = new Date(
      this.now().getTime() + this.extractTtlSeconds * 1000,
    ).toISOString();
    const chunks = chunkRows(rows);
    const statements: D1PreparedStatement[] = [];
    if (cached) {
      statements.push(
        this.db
          .prepare("DELETE FROM dvf_extract_chunks WHERE cache_key = ?")
          .bind(cacheKey),
      );
    }
    statements.push(
      this.db
        .prepare(
          `INSERT INTO dvf_extracts
           (cache_key, resource_id, delivery, delivery_title, zone_json, filters_json, extractor_version, source_url, row_count, chunk_count, fetched_at, last_verified_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(cache_key) DO UPDATE SET
             delivery_title = excluded.delivery_title,
             zone_json = excluded.zone_json,
             filters_json = excluded.filters_json,
             extractor_version = excluded.extractor_version,
             source_url = excluded.source_url,
             row_count = excluded.row_count,
             chunk_count = excluded.chunk_count,
             fetched_at = excluded.fetched_at,
             last_verified_at = excluded.last_verified_at,
             expires_at = excluded.expires_at`,
        )
        .bind(
          cacheKey,
          resource.resource_id,
          delivery,
          title,
          JSON.stringify(box),
          JSON.stringify(filters),
          DVF_EXTRACTOR_VERSION,
          url,
          rows.length,
          chunks.length,
          timestamp,
          timestamp,
          expiresAt,
        ),
    );
    chunks.forEach((chunk, index) => {
      statements.push(
        this.db
          .prepare(
            `INSERT INTO dvf_extract_chunks (cache_key, chunk_index, rows_json)
             VALUES (?, ?, ?)`,
          )
          .bind(cacheKey, index, chunk),
      );
    });
    await this.db.batch(statements);
    const stale = await this.db
      .prepare(
        `SELECT cache_key FROM dvf_extracts
         WHERE resource_id = ? AND cache_key <> ?
           AND (
             expires_at <= ?
             OR (
               zone_json = ? AND filters_json = ?
               AND extractor_version = ?
             )
           )`,
      )
      .bind(
        resource.resource_id,
        cacheKey,
        timestamp,
        JSON.stringify(box),
        JSON.stringify(filters),
        DVF_EXTRACTOR_VERSION,
      )
      .all<Row>();
    const prune: D1PreparedStatement[] = [];
    for (const row of stale.results ?? []) {
      prune.push(
        this.db
          .prepare("DELETE FROM dvf_extract_chunks WHERE cache_key = ?")
          .bind(row.cache_key),
        this.db
          .prepare("DELETE FROM dvf_extracts WHERE cache_key = ?")
          .bind(row.cache_key),
      );
    }
    if (prune.length > 0) await this.db.batch(prune);
  }

  private async fetchExtract(url: string): Promise<DvfRawRow[]> {
    return parseDvfCsv(
      await this.fetchText(url, this.maxExtractBytes, "text/csv"),
    );
  }

  private async fetchJson<T>(value: string, maximumBytes: number): Promise<T> {
    const text = await this.fetchText(value, maximumBytes, "application/json");
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new DomainError(
        502,
        "dvf_invalid_response",
        "La source DVF a renvoyé un JSON invalide",
        { hostname: assertDvfOfficialUrl(value).hostname },
      );
    }
  }

  private async fetchText(
    value: string,
    maximumBytes: number,
    accept: string,
  ): Promise<string> {
    const url = assertDvfOfficialUrl(value);
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "GET",
        headers: { Accept: accept },
        redirect: "manual",
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      if (error instanceof DomainError) throw error;
      const timedOut =
        error instanceof Error &&
        ["AbortError", "TimeoutError"].includes(error.name);
      throw new DomainError(
        timedOut ? 504 : 502,
        timedOut ? "dvf_source_timeout" : "dvf_source_unavailable",
        timedOut
          ? "La source DVF a dépassé le délai imparti"
          : "La source DVF est injoignable",
        {
          hostname: url.hostname,
          error_name: error instanceof Error ? error.name : "UnknownError",
          error_message: sanitizedFetchErrorMessage(error),
        },
      );
    }
    if (
      response.type === "opaqueredirect" ||
      [301, 302, 303, 307, 308].includes(response.status)
    ) {
      throw new DomainError(
        502,
        "dvf_invalid_redirect",
        "La source DVF a répondu par une redirection refusée",
        {
          hostname: url.hostname,
          status: response.status || null,
          location_hostname: redirectHostname(response, url),
        },
      );
    }
    if (response.status === 429) {
      throw new DomainError(
        429,
        "dvf_rate_limited",
        "Le quota de la source DVF est atteint ; réessayer plus tard",
        { retry_after: Number(response.headers.get("Retry-After")) || 60 },
      );
    }
    if (!response.ok) {
      throw new DomainError(
        502,
        "dvf_source_unavailable",
        `La source DVF a répondu HTTP ${response.status}`,
        { hostname: url.hostname, status: response.status },
      );
    }
    return readLimitedText(response, maximumBytes);
  }
}

export function dvfServiceOptions(env: {
  DVF_TIMEOUT_MS?: string;
  DVF_EXTRACT_TTL_SECONDS?: string;
}): DvfServiceOptions {
  return {
    timeoutMs: Number(env.DVF_TIMEOUT_MS) || 10_000,
    extractTtlSeconds: Number(env.DVF_EXTRACT_TTL_SECONDS) || 604_800,
  };
}
