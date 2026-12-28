import { locationPrecisionLabels } from "./labels";
import { propertyPermalink } from "./permalink";
import type { Property } from "./types";
import { travelEstimationSummary, travelSummary } from "./property-summary";

const numberFormat = new Intl.NumberFormat("fr-FR", {
  maximumFractionDigits: 2,
});

const singleLine = (value: string) => value.replace(/\s+/g, " ").trim();

export function formatPropertyBullet(
  property: Pick<
    Property,
    | "numeric_id"
    | "address_label"
    | "surface_m2"
    | "bedrooms"
    | "bedrooms_status"
    | "price_eur"
  >,
): string {
  const bedrooms =
    property.bedrooms === null
      ? property.bedrooms_status === "unknown"
        ? "chambres inconnues"
        : "chambres contestées"
      : `${property.bedrooms} ch.${property.bedrooms_status === "approximate" ? " approx." : property.bedrooms_status === "disputed" ? " (contesté)" : ""}`;
  return `- #${property.numeric_id} : ${property.address_label} | ${numberFormat.format(property.surface_m2)} m² | ${bedrooms} | ${numberFormat.format(property.price_eur)} €`;
}

function travelLines(property: Property): string[] {
  return property.travel
    .filter((travel) => travel.estimation)
    .map((travel) => {
      const details = [travelSummary(travel), travelEstimationSummary(travel)]
        .filter((value) => value !== null)
        .join(" | ");
      return `  - ${travel.name || "Destination"} | ${details}`;
    });
}

function shareLocation(property: Property): string {
  const location = property.location;
  if (!location) {
    return `${singleLine(property.address_label)} — localisation précise à confirmer`;
  }
  const uncertainty =
    location.uncertainty_radius_m === null
      ? "rayon d’incertitude à préciser"
      : `rayon d’incertitude ± ${numberFormat.format(location.uncertainty_radius_m)} m`;
  return `${singleLine(location.normalized_address)} — ${location.latitude}, ${location.longitude} ; précision ${locationPrecisionLabels[location.precision].toLowerCase()}, ${uncertainty}`;
}

export function exportProperties(properties: Property[]): string {
  return (
    properties
      .map((property) =>
        [formatPropertyBullet(property), ...travelLines(property)].join("\n"),
      )
      .join("\n") + (properties.length > 0 ? "\n" : "")
  );
}

export function shareProperties(
  properties: Property[],
  origin: string,
): string {
  return (
    properties
      .map((property) =>
        [
          formatPropertyBullet(property),
          `  - Description : ${singleLine(property.description ?? "") || "non renseignée"}`,
          `  - Localisation : ${shareLocation(property)}`,
          ...travelLines(property),
          `  - Fiche Tanière : ${propertyPermalink(property.numeric_id, origin)}`,
          ...(property.urls.length > 0
            ? [...property.urls]
                .sort((left, right) => left.position - right.position)
                .map((url) => `  - Annonce : ${url.url}`)
            : ["  - Annonces : aucune URL associée"]),
        ].join("\n"),
      )
      .join("\n") + (properties.length > 0 ? "\n" : "")
  );
}
