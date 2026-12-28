import { NotFoundError } from "./errors";

export type Row = Record<string, unknown>;

export function now(): string {
  return new Date().toISOString();
}

export function isoFromNow(seconds: number): string {
  return new Date(Date.now() + seconds * 1000).toISOString();
}

export const MAX_CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

export function cacheTtlSeconds(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Math.floor(value), MAX_CACHE_TTL_SECONDS);
}

export function asString(value: unknown): string {
  return String(value ?? "");
}

export function asNumber(value: unknown): number {
  return Number(value);
}

export function asNullableNumber(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

export function asBoolean(value: unknown): boolean {
  return value === true || value === 1 || value === "1";
}

export function asNullableString(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

export function parseJson<T>(value: unknown, fallback: T): T {
  if (typeof value !== "string") return fallback;
  try {
    return JSON.parse(value) as T;
  } catch {
    return fallback;
  }
}

export async function requireRow(
  db: D1Database,
  sql: string,
  values: unknown[] = [],
): Promise<Row> {
  const row = await db
    .prepare(sql)
    .bind(...values)
    .first<Row>();
  if (!row) throw new NotFoundError();
  return row;
}

export async function getDataVersion(db: D1Database): Promise<number> {
  const row = await db
    .prepare("SELECT value FROM app_meta WHERE key = 'data_version'")
    .first<Row>();
  return Number(row?.value ?? 1);
}

export function bumpDataVersion(
  db: D1Database,
  expectedProperty?: { id: string; version: number },
): D1PreparedStatement {
  const statement = db.prepare(
    "UPDATE app_meta SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT) WHERE key = 'data_version'" +
      (expectedProperty
        ? " AND EXISTS (SELECT 1 FROM properties WHERE id = ? AND version = ?)"
        : ""),
  );
  return expectedProperty
    ? statement.bind(expectedProperty.id, expectedProperty.version)
    : statement;
}

export async function hashText(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${stableJson(item)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
