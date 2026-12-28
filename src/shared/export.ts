import type { Property } from "./types";
import { travelEstimationSummary, travelSummary } from "./property-summary";

const numberFormat = new Intl.NumberFormat("fr-FR", {
  maximumFractionDigits: 2,
});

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

export function exportProperties(properties: Property[]): string {
  return (
    properties
      .map((property) =>
        [
          formatPropertyBullet(property),
          ...property.travel
            .filter((travel) => travel.estimation)
            .map(
              (travel) =>
                `  - ${travel.name || "Destination"} | ${travelSummary(travel)} | ${travelEstimationSummary(travel)}`,
            ),
        ].join("\n"),
      )
      .join("\n") + (properties.length > 0 ? "\n" : "")
  );
}
