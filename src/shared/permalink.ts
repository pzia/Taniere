import type { Property } from "./types";

export type PropertyPermalinkResolution<T> =
  | { status: "none" }
  | { status: "invalid" }
  | { status: "unknown"; numericId: number }
  | { status: "found"; numericId: number; property: T };

export function propertyPermalink(numericId: number, origin: string): string {
  if (!Number.isSafeInteger(numericId) || numericId <= 0) {
    throw new RangeError("Identifiant numérique de bien invalide");
  }
  const url = new URL("/", origin);
  url.searchParams.set("bien", String(numericId));
  return url.toString();
}

export function resolvePropertyPermalink<
  T extends Pick<Property, "numeric_id">,
>(search: string, properties: readonly T[]): PropertyPermalinkResolution<T> {
  const value = new URLSearchParams(search).get("bien");
  if (value === null) return { status: "none" };
  if (!/^[1-9]\d*$/.test(value)) return { status: "invalid" };
  const numericId = Number(value);
  if (!Number.isSafeInteger(numericId)) return { status: "invalid" };
  const property = properties.find(
    (candidate) => candidate.numeric_id === numericId,
  );
  return property
    ? { status: "found", numericId, property }
    : { status: "unknown", numericId };
}
