import type { Property } from "./types";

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
