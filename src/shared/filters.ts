import { DEFAULT_TRAVEL_CONTEXT } from "./travel-context";
import type { Destination, Property, PropertyFilters } from "./types";

function inRange(
  value: number | null,
  min: number | undefined,
  max: number | undefined,
): boolean {
  if (min === undefined && max === undefined) return true;
  if (value === null) return false;
  return (
    (min === undefined || value >= min) && (max === undefined || value <= max)
  );
}

export function evaluateTravel(
  property: Property,
  filters: PropertyFilters,
  destinations: Destination[],
): Property {
  const limits = filters.destination_limits ?? [];
  const context = filters.travel_context ?? DEFAULT_TRAVEL_CONTEXT;
  const travel = destinations.map((destination) => {
    const limit = limits.find(
      (candidate) => candidate.destination_id === destination.id,
    );
    const existing = property.travel.find(
      (candidate) =>
        candidate.destination_id === destination.id &&
        candidate.destination_version === destination.version &&
        candidate.context_key === context,
    );
    const included = Boolean(limit && destination.active);
    const duration = existing?.duration_seconds ?? null;
    const thresholdPassed =
      included && duration !== null && limit
        ? duration < limit.max_seconds
        : null;
    return {
      context_key: context,
      destination_id: destination.id,
      name: destination.name,
      destination_version: destination.version,
      active: destination.active,
      included,
      filtered: included,
      max_seconds: limit?.max_seconds ?? null,
      duration_seconds: duration,
      best_mode: existing?.best_mode ?? null,
      distance_m: existing?.distance_m ?? null,
      partial: existing?.partial ?? false,
      approximate: (property.location?.uncertainty_radius_m ?? 0) > 0,
      uncertainty_radius_m: property.location?.uncertainty_radius_m ?? null,
      threshold_passed: thresholdPassed,
      error:
        included && duration === null
          ? (existing?.error ?? "Temps indisponible")
          : null,
      error_code: existing?.error_code,
      estimation: existing?.estimation,
    };
  });
  return { ...property, travel };
}

export function filterProperties(
  input: Property[],
  filters: PropertyFilters,
  destinations: Destination[],
  currentYear = new Date().getUTCFullYear(),
): Property[] {
  const limits = filters.destination_limits ?? [];
  const activeDestinations = destinations.filter(
    (destination) => destination.active,
  );
  for (const limit of limits) {
    if (
      !activeDestinations.some(
        (destination) => destination.id === limit.destination_id,
      )
    ) {
      throw new Error(
        `Destination inactive ou inconnue : ${limit.destination_id}`,
      );
    }
  }

  const filtered = input
    .map((property) => evaluateTravel(property, filters, activeDestinations))
    .filter((property) => {
      if (filters.candidates_only && !property.is_candidate) return false;
      if (filters.status_code && property.status_code !== filters.status_code)
        return false;
      if (
        !inRange(
          property.price_eur,
          filters.min_price_eur,
          filters.max_price_eur,
        )
      )
        return false;
      if (
        !inRange(
          property.surface_m2,
          filters.min_surface_m2,
          filters.max_surface_m2,
        )
      )
        return false;
      if (
        !inRange(property.bedrooms, filters.min_bedrooms, filters.max_bedrooms)
      )
        return false;
      if (
        filters.bedrooms_status &&
        property.bedrooms_status !== filters.bedrooms_status
      )
        return false;
      if (
        !inRange(
          property.service_rooms,
          filters.min_service_rooms,
          filters.max_service_rooms,
        )
      )
        return false;
      if (
        !inRange(
          property.convertible_rooms,
          filters.min_convertible_rooms,
          filters.max_convertible_rooms,
        )
      )
        return false;
      if (
        !inRange(
          property.living_room_m2,
          filters.min_living_room_m2,
          filters.max_living_room_m2,
        )
      )
        return false;
      if (
        !inRange(
          property.ceiling_height_m,
          filters.min_ceiling_height_m,
          filters.max_ceiling_height_m,
        )
      )
        return false;
      if (
        !inRange(
          property.building_year,
          filters.building_year_min,
          filters.building_year_max,
        )
      )
        return false;
      const age =
        property.building_year === null
          ? null
          : currentYear - property.building_year;
      if (!inRange(age, filters.building_age_min, filters.building_age_max))
        return false;

      for (const [key, expected] of Object.entries(filters.metadata ?? {})) {
        const metadata = property.metadata.find(
          (candidate) => candidate.definition_key === key,
        );
        if (!metadata || metadata.value !== expected) return false;
      }

      if (limits.length > 0) {
        if (
          !property.location ||
          property.location.uncertainty_radius_m === null
        )
          return false;
        for (const limit of limits) {
          const result = property.travel.find(
            (candidate) => candidate.destination_id === limit.destination_id,
          );
          if (
            !result?.included ||
            result.duration_seconds === null ||
            result.duration_seconds >= limit.max_seconds
          ) {
            return false;
          }
        }
      }
      return true;
    });

  const sort = filters.sort ?? "updated_desc";
  return filtered.sort((left, right) => {
    switch (sort) {
      case "price_asc":
        return (
          left.price_eur - right.price_eur || left.numeric_id - right.numeric_id
        );
      case "price_desc":
        return (
          right.price_eur - left.price_eur || left.numeric_id - right.numeric_id
        );
      case "surface_desc":
        return (
          right.surface_m2 - left.surface_m2 ||
          left.numeric_id - right.numeric_id
        );
      case "numeric_id_asc":
        return left.numeric_id - right.numeric_id;
      case "updated_desc":
        return (
          right.updated_at.localeCompare(left.updated_at) ||
          left.numeric_id - right.numeric_id
        );
    }
  });
}
