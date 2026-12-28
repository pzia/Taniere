import type { Property, TravelDestination } from "./types";

export function bedroomStatusLabel(
  status: Property["bedrooms_status"],
): string {
  switch (status) {
    case "confirmed":
      return "confirmé";
    case "approximate":
      return "approximatif";
    case "disputed":
      return "contesté";
    case "unknown":
      return "inconnu";
  }
}

export function bedroomSummary(property: Property): string {
  if (property.bedrooms_status === "unknown") return "Chambres inconnues";
  if (property.bedrooms === null) {
    return property.bedrooms_status === "disputed"
      ? "Nombre de chambres contesté"
      : `Nombre de chambres non arbitré (${bedroomStatusLabel(property.bedrooms_status)})`;
  }
  return `${property.bedrooms} chambre${property.bedrooms > 1 ? "s" : ""} (${bedroomStatusLabel(property.bedrooms_status)})`;
}

export function shortDescription(
  description: string | null,
  maximum = 240,
): string {
  const normalized = description?.replace(/\s+/g, " ").trim() ?? "";
  if (!normalized) return "Description non renseignée";
  if (normalized.length <= maximum) return normalized;
  return `${normalized.slice(0, maximum - 1).trimEnd()}…`;
}

export function syntheticDescription(property: Property): string {
  const facts = [
    `${property.price_eur.toLocaleString("fr-FR")} €`,
    `${property.surface_m2.toLocaleString("fr-FR")} m²`,
    bedroomSummary(property),
  ];
  if (property.living_room_m2 !== null)
    facts.push(`salon ${property.living_room_m2.toLocaleString("fr-FR")} m²`);
  return `${facts.join(" · ")}. ${shortDescription(property.description)}`;
}

export function pricePerSquareMeter(
  property: Pick<Property, "price_eur" | "surface_m2">,
): string {
  if (property.surface_m2 <= 0) return "Prix au m² indisponible";
  return `${Math.round(property.price_eur / property.surface_m2).toLocaleString("fr-FR")} €/m²`;
}

export function travelEstimationSummary(
  travel: TravelDestination,
): string | null {
  const estimation = travel.estimation;
  if (!estimation) return null;
  const summary = [
    estimation.schedule_type === "theoretical" ? "Estimation théorique" : null,
    estimation.data_valid_until
      ? `Validité des horaires jusqu’au ${new Date(estimation.data_valid_until).toLocaleDateString("fr-FR")}`
      : null,
  ]
    .filter((value) => value !== null)
    .join(" · ");
  return summary || null;
}

export function travelEstimationDiagnostic(
  travel: TravelDestination,
): string | null {
  const estimation = travel.estimation;
  if (!estimation) return null;
  return [
    `Fournisseur ${estimation.provider.toUpperCase()}`,
    estimation.schedule_type,
    `contexte ${new Date(estimation.requested_at).toLocaleString("fr-FR")}`,
    estimation.time_zone ? `fuseau ${estimation.time_zone}` : null,
    estimation.calendar_version
      ? `calendrier ${estimation.calendar_version}`
      : null,
    estimation.rule_version ? `règle ${estimation.rule_version}` : null,
    `moteur ${estimation.engine_version ?? "non communiqué"}`,
    `GTFS ${estimation.gtfs_version ?? "non communiqué"}`,
    `OSM ${estimation.osm_version ?? "non communiqué"}`,
    estimation.data_valid_from
      ? `validité à partir du ${new Date(estimation.data_valid_from).toLocaleDateString("fr-FR")}`
      : null,
    estimation.data_valid_until
      ? `validité jusqu’au ${new Date(estimation.data_valid_until).toLocaleDateString("fr-FR")}`
      : null,
  ]
    .filter((value) => value !== null)
    .join(" · ");
}

export function travelErrorSummary(travel: TravelDestination): string | null {
  if (!travel.error_code && !travel.error) return null;
  const code = travel.error_code?.toLowerCase() ?? "";
  if (code.includes("quota")) {
    return "Calcul temporairement indisponible : quota de calcul atteint.";
  }
  if (code.includes("auth")) {
    return "Calcul indisponible : configuration du service de transport à vérifier.";
  }
  if (code.includes("timeout")) {
    return "Le service de transport a mis trop de temps à répondre.";
  }
  if (
    code.includes("not_found") ||
    code.includes("no_route") ||
    code.includes("no-route")
  ) {
    return "Aucun trajet correspondant n’a été trouvé.";
  }
  return "Le temps de trajet n’a pas pu être actualisé.";
}

export function travelSummary(travel: TravelDestination): string {
  const duration =
    travel.duration_seconds === null
      ? "Temps indisponible"
      : `${travel.approximate ? "≈ " : ""}${Math.round(travel.duration_seconds / 60)} min`;
  const mode = travel.best_mode
    ? travel.best_mode === "walk"
      ? "marche"
      : "transports en commun"
    : null;
  const threshold = travel.included
    ? travel.max_seconds === null
      ? "seuil non renseigné"
      : travel.duration_seconds === null || travel.threshold_passed === null
        ? `seuil strict < ${travel.max_seconds / 60} min non évaluable`
        : `seuil strict < ${travel.max_seconds / 60} min : ${travel.threshold_passed ? "respecté" : "non respecté"}`
    : "non filtré";
  const uncertainty = travel.approximate
    ? travel.uncertainty_radius_m === null
      ? "incertitude à préciser"
      : `± ${travel.uncertainty_radius_m} m`
    : null;
  return [
    duration,
    mode,
    threshold,
    travel.partial ? "résultat partiel" : null,
    uncertainty,
  ]
    .filter((value) => value !== null)
    .join(" · ");
}
