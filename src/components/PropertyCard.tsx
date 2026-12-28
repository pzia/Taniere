import { useEffect, useRef } from "react";
import { accessibleStatusColor } from "../shared/colors";
import {
  availabilityStatusLabels,
  linkStatusLabels,
  locationPrecisionLabels,
} from "../shared/labels";
import {
  bedroomSummary,
  pricePerSquareMeter,
  travelErrorSummary,
  travelEstimationSummary,
  travelSummary,
} from "../shared/property-summary";
import type { Property } from "../shared/types";
import { StatusBadge } from "./StatusBadge";

export function PropertyCard({
  property,
  selected,
  onSelect,
  onOpen,
}: {
  property: Property;
  selected: boolean;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const card = useRef<HTMLElement>(null);
  const statusColor = accessibleStatusColor(property.status_color);
  const location = property.location;
  const uncertaintyRadius = location?.uncertainty_radius_m;
  const approximateLocation = Boolean(
    location &&
    (location.precision === "approximate" ||
      location.precision === "interpolated" ||
      (uncertaintyRadius ?? 0) > 0),
  );
  const unavailableLinks = property.urls.filter(
    (url) =>
      url.availability === "unavailable" ||
      url.link_status === "expired" ||
      url.link_status === "broken",
  ).length;
  useEffect(() => {
    if (selected) card.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  return (
    <article
      ref={card}
      id={`property-card-${property.id}`}
      className={`property-card${selected ? " is-selected" : ""}`}
      style={{ borderLeftColor: statusColor }}
      aria-current={selected ? "true" : undefined}
      data-property-id={property.id}
    >
      <header>
        <div>
          <span className="property-number">#{property.numeric_id}</span>
          <h3>
            <button
              type="button"
              className="property-title-button"
              style={{ color: statusColor }}
              aria-pressed={selected}
              aria-label={`Afficher ${property.address_label} sur la carte`}
              onClick={() => onSelect(property.id)}
            >
              {property.address_label}
            </button>
          </h3>
          {selected && <span className="selection-label">Sélectionné</span>}
        </div>
        <StatusBadge
          label={property.status_label}
          color={property.status_color}
        />
      </header>
      <p className="property-price">
        {property.price_eur.toLocaleString("fr-FR")} € ·{" "}
        {property.surface_m2.toLocaleString("fr-FR")} m² ·{" "}
        {pricePerSquareMeter(property)}
      </p>
      <p className="property-primary">{bedroomSummary(property)}</p>

      {property.travel.length > 0 && (
        <ul className="travel-list concise">
          {property.travel.map((travel) => (
            <li key={travel.destination_id}>
              <strong>{travel.name || "Destination"}</strong> :{" "}
              {travelSummary(travel)}
              {travelEstimationSummary(travel) && (
                <small className="muted">
                  <br />
                  {travelEstimationSummary(travel)}
                </small>
              )}
              {travelErrorSummary(travel) && (
                <small className="warning">
                  <br />
                  {travelErrorSummary(travel)}
                </small>
              )}
            </li>
          ))}
        </ul>
      )}

      {!location && (
        <p className="warning">
          Localisation à préciser — absente de la carte et des filtres de
          trajet.
        </p>
      )}
      {approximateLocation && (
        <p className="warning">
          Localisation{" "}
          {location?.precision
            ? locationPrecisionLabels[location.precision].toLowerCase()
            : "approximative"}
          {" — "}
          {uncertaintyRadius !== null && uncertaintyRadius !== undefined
            ? `rayon d’incertitude ± ${uncertaintyRadius} m.`
            : "rayon d’incertitude à préciser."}
        </p>
      )}
      {unavailableLinks > 0 && (
        <p className="warning">
          {unavailableLinks} lien(s) expiré, cassé ou indisponible(s). Consultez
          les détails pour le suivi.
        </p>
      )}

      <button
        type="button"
        className="primary"
        onClick={() => onOpen(property.id)}
      >
        Ouvrir et modifier
      </button>

      <details className="technical-details property-secondary-details">
        <summary>Détails, localisation et annonces</summary>
        <div className="stack-form">
          <p>
            Salon :{" "}
            {property.living_room_m2 === null
              ? "surface inconnue"
              : `${property.living_room_m2.toLocaleString("fr-FR")} m²`}
            <br />
            Hauteur :{" "}
            {property.ceiling_height_m === null
              ? "inconnue"
              : `${property.ceiling_height_m.toLocaleString("fr-FR")} m`}
            <br />
            Année : {property.building_year ?? "inconnue"}
            {property.service_rooms !== null && (
              <>
                <br />
                Chambres de service : {property.service_rooms}
              </>
            )}
            {property.convertible_rooms !== null && (
              <>
                <br />
                Pièces convertibles : {property.convertible_rooms}
              </>
            )}
          </p>
          <p className="muted">
            Localisation :{" "}
            {location
              ? locationPrecisionLabels[location.precision]
              : "à préciser"}
            {location &&
              uncertaintyRadius !== null &&
              uncertaintyRadius !== undefined && (
                <> · rayon ± {uncertaintyRadius} m</>
              )}
            {location && uncertaintyRadius === null && <> · rayon à préciser</>}
          </p>
          <div>
            <h4>Annonces ({property.urls.length})</h4>
            {property.urls.length === 0 ? (
              <p>Aucune annonce associée.</p>
            ) : (
              <ul className="listing-summary-list">
                {property.urls.map((url) => (
                  <li key={url.id}>
                    <a href={url.url} target="_blank" rel="noreferrer nofollow">
                      {url.url}
                    </a>
                    <br />
                    <span className="muted">
                      {linkStatusLabels[url.link_status]} ·{" "}
                      {availabilityStatusLabels[url.availability]} ·{" "}
                      {url.last_verified_at
                        ? `vérifié le ${new Date(url.last_verified_at).toLocaleString("fr-FR")}`
                        : "jamais vérifié"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </details>
    </article>
  );
}
