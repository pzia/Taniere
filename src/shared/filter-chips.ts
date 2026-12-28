import { metadataLabel } from "./labels";
import { DEFAULT_TRAVEL_CONTEXT } from "./travel-context";
import { bedroomStatusLabel } from "./property-summary";
import type {
  Destination,
  MetadataDefinition,
  PropertyFilters,
  Status,
} from "./types";

export const numericFilterKeys = [
  "min_price_eur",
  "max_price_eur",
  "min_surface_m2",
  "max_surface_m2",
  "min_bedrooms",
  "max_bedrooms",
  "min_service_rooms",
  "max_service_rooms",
  "min_convertible_rooms",
  "max_convertible_rooms",
  "min_living_room_m2",
  "max_living_room_m2",
  "min_ceiling_height_m",
  "max_ceiling_height_m",
  "building_year_min",
  "building_year_max",
  "building_age_min",
  "building_age_max",
] as const;

export type NumericFilterKey = (typeof numericFilterKeys)[number];

const numericLabels: Record<
  NumericFilterKey,
  { label: string; unit?: string }
> = {
  min_price_eur: { label: "Prix min", unit: "€" },
  max_price_eur: { label: "Prix max", unit: "€" },
  min_surface_m2: { label: "Surface min", unit: "m²" },
  max_surface_m2: { label: "Surface max", unit: "m²" },
  min_bedrooms: { label: "Chambres min" },
  max_bedrooms: { label: "Chambres max" },
  min_service_rooms: { label: "Chambres de service min" },
  max_service_rooms: { label: "Chambres de service max" },
  min_convertible_rooms: { label: "Pièces convertibles min" },
  max_convertible_rooms: { label: "Pièces convertibles max" },
  min_living_room_m2: { label: "Salon min", unit: "m²" },
  max_living_room_m2: { label: "Salon max", unit: "m²" },
  min_ceiling_height_m: { label: "Hauteur min", unit: "m" },
  max_ceiling_height_m: { label: "Hauteur max", unit: "m" },
  building_year_min: { label: "Année min" },
  building_year_max: { label: "Année max" },
  building_age_min: { label: "Âge min", unit: "ans" },
  building_age_max: { label: "Âge max", unit: "ans" },
};

export const sortFilterLabels: Record<
  NonNullable<PropertyFilters["sort"]>,
  string
> = {
  updated_desc: "Plus récents",
  price_asc: "Prix croissant",
  price_desc: "Prix décroissant",
  surface_desc: "Surface décroissante",
  numeric_id_asc: "Numéro",
};

export interface AppliedFilterChip {
  id: string;
  label: string;
}

export function defaultPropertyFilters(): PropertyFilters {
  return {
    candidates_only: true,
    destination_limits: [],
    travel_context: DEFAULT_TRAVEL_CONTEXT,
    sort: "updated_desc",
  };
}

export function clonePropertyFilters(
  filters: PropertyFilters,
): PropertyFilters {
  return {
    ...filters,
    destination_limits: (filters.destination_limits ?? []).map((limit) => ({
      ...limit,
    })),
    ...(filters.metadata ? { metadata: { ...filters.metadata } } : {}),
  };
}

export function appliedFilterChips(
  filters: PropertyFilters,
  destinations: Destination[],
  statuses: Status[],
  definitions: MetadataDefinition[],
): AppliedFilterChip[] {
  const chips: AppliedFilterChip[] = [];
  if (!filters.candidates_only)
    chips.push({ id: "candidates", label: "Non-candidats inclus" });
  if (filters.status_code) {
    const status = statuses.find((item) => item.code === filters.status_code);
    chips.push({
      id: "status",
      label: `Statut : ${status?.label ?? filters.status_code}`,
    });
  }
  for (const key of numericFilterKeys) {
    const value = filters[key];
    if (value === undefined) continue;
    const definition = numericLabels[key];
    chips.push({
      id: key,
      label: `${definition.label} : ${value.toLocaleString("fr-FR")}${definition.unit ? ` ${definition.unit}` : ""}`,
    });
  }
  if (filters.bedrooms_status)
    chips.push({
      id: "bedrooms-status",
      label: `Chambres : ${bedroomStatusLabel(filters.bedrooms_status)}`,
    });
  for (const [key, value] of Object.entries(filters.metadata ?? {})) {
    const definition = definitions.find((item) => item.key === key);
    const display =
      typeof value === "boolean" ? (value ? "Oui" : "Non") : String(value);
    chips.push({
      id: `metadata:${key}`,
      label: `${metadataLabel(key)}${definition?.unit ? ` (${definition.unit})` : ""} : ${display}`,
    });
  }
  for (const limit of filters.destination_limits ?? []) {
    const destination = destinations.find(
      (item) => item.id === limit.destination_id,
    );
    chips.push({
      id: `destination:${limit.destination_id}`,
      label: `${destination?.name ?? "Destination"} : moins de ${limit.max_seconds / 60} min`,
    });
  }
  if (
    filters.travel_context &&
    filters.travel_context !== DEFAULT_TRAVEL_CONTEXT
  )
    chips.push({
      id: "travel-context",
      label: `Contexte horaire : ${filters.travel_context}`,
    });
  if (filters.sort && filters.sort !== "updated_desc")
    chips.push({
      id: "sort",
      label: `Tri : ${sortFilterLabels[filters.sort]}`,
    });
  return chips;
}

export function removeFilterChip(
  filters: PropertyFilters,
  chipId: string,
): PropertyFilters {
  const next = clonePropertyFilters(filters);
  if (chipId === "candidates") next.candidates_only = true;
  else if (chipId === "status") delete next.status_code;
  else if (chipId === "bedrooms-status") delete next.bedrooms_status;
  else if (chipId === "sort") next.sort = "updated_desc";
  else if (chipId === "travel-context")
    next.travel_context = DEFAULT_TRAVEL_CONTEXT;
  else if (chipId.startsWith("metadata:")) {
    const key = chipId.slice("metadata:".length);
    if (next.metadata) {
      delete next.metadata[key];
      if (Object.keys(next.metadata).length === 0) delete next.metadata;
    }
  } else if (chipId.startsWith("destination:")) {
    const destinationId = chipId.slice("destination:".length);
    next.destination_limits = next.destination_limits.filter(
      (limit) => limit.destination_id !== destinationId,
    );
  } else if ((numericFilterKeys as readonly string[]).includes(chipId)) {
    const key = chipId as NumericFilterKey;
    delete next[key];
  }
  return next;
}
