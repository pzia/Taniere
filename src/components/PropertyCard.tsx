import { useEffect, useRef } from "react";
import { accessibleStatusColor } from "../shared/colors";
import { bedroomSummary } from "../shared/property-summary";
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
        {property.surface_m2.toLocaleString("fr-FR")} m²
      </p>
      <p>
        {bedroomSummary(property)}
        {property.service_rooms !== null
          ? ` · ${property.service_rooms} ch. de service`
          : ""}
        {property.convertible_rooms !== null
          ? ` · ${property.convertible_rooms} convertible(s)`
          : ""}
        <br />
        Salon : {property.living_room_m2 ?? "inconnu"} m² · Hauteur :{" "}
        {property.ceiling_height_m ?? "inconnue"} m · Année :{" "}
        {property.building_year ?? "inconnue"}
      </p>
      <p className={property.location ? "muted" : "warning"}>
        {property.location
          ? `Localisation ${property.location.precision}${property.location.uncertainty_radius_m !== null ? ` ± ${property.location.uncertainty_radius_m} m` : " · rayon à préciser"}`
          : "Localisation à préciser — absente de la carte et des filtres de trajet"}
      </p>
      {property.travel.length > 0 && (
        <ul className="travel-list">
          {property.travel.map((travel) => (
            <li key={travel.destination_id}>
              <strong>{travel.name}</strong> :{" "}
              {travel.duration_seconds !== null
                ? `${travel.approximate ? "≈ " : ""}${Math.round(travel.duration_seconds / 60)} min`
                : "Temps indisponible"}
              {travel.best_mode
                ? ` (${travel.best_mode === "walk" ? "marche" : "transport"})`
                : ""}
              {travel.partial ? " · partiel" : ""}
              {travel.included
                ? ` · seuil ${travel.max_seconds! / 60} min · ${travel.threshold_passed ? "respecté" : "non respecté"}`
                : " · non filtrée"}
              {travel.approximate
                ? ` · ± ${travel.uncertainty_radius_m} m`
                : ""}
            </li>
          ))}
        </ul>
      )}
      {property.urls.length > 0 && (
        <p className="muted">
          {property.urls.length} annonce(s) ·{" "}
          {
            property.urls.filter(
              (url) =>
                url.availability === "unavailable" ||
                url.link_status === "expired" ||
                url.link_status === "broken",
            ).length
          }{" "}
          lien(s) expiré/cassé/indisponible
        </p>
      )}
      <button
        type="button"
        className="primary"
        onClick={() => onOpen(property.id)}
      >
        Ouvrir et modifier
      </button>
    </article>
  );
}
