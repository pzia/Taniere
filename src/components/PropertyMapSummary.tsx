import {
  bedroomSummary,
  shortDescription,
  travelEstimationSummary,
} from "../shared/property-summary";
import type { Property, Status } from "../shared/types";
import { CoverPhoto } from "./CoverPhoto";
import { StatusBadge } from "./StatusBadge";

export function PropertyMapSummary({
  property,
  onOpen,
}: {
  property: Property;
  onOpen: (id: string) => void;
}) {
  const availableTravel = property.travel
    .filter((travel) => travel.duration_seconds !== null)
    .slice(0, 3);
  const location = property.location;
  const uncertaintyRadius = location?.uncertainty_radius_m;
  const approximateLocation = Boolean(
    location &&
    (location.precision === "approximate" ||
      location.precision === "interpolated" ||
      (uncertaintyRadius ?? 0) > 0),
  );
  const coverSource = property.cover_photo
    ? property.urls.some((url) => url.id === property.cover_photo?.url_id)
      ? "annonce associée"
      : property.cover_photo.author === "agent"
        ? "apport agent approuvé"
        : "apport utilisateur explicite"
    : null;
  return (
    <article
      className="map-property-summary"
      aria-label={`Résumé de ${property.address_label}`}
      data-property-id={property.id}
    >
      <div className="map-summary-primary">
        <h3>
          #{property.numeric_id} — {property.address_label}
        </h3>
        <StatusBadge
          label={property.status_label}
          color={property.status_color}
        />
        <p className="property-price">
          {property.price_eur.toLocaleString("fr-FR")} € ·{" "}
          {property.surface_m2.toLocaleString("fr-FR")} m²
        </p>
      </div>
      <div className="map-summary-secondary">
        <CoverPhoto
          photo={property.cover_photo}
          className="map-summary-cover"
        />
        {coverSource && (
          <p className="muted">Source de la photo : {coverSource}</p>
        )}
        <p>{bedroomSummary(property)}</p>
        <p>{shortDescription(property.description, 180)}</p>
        {approximateLocation && (
          <p className="warning">
            {uncertaintyRadius !== null && uncertaintyRadius !== undefined
              ? `Localisation approximative : rayon d’incertitude de ${uncertaintyRadius} m.`
              : "Localisation approximative : rayon d’incertitude à préciser."}
          </p>
        )}
        <div>
          <strong>Temps de trajet disponibles</strong>
          {availableTravel.length > 0 ? (
            <ul className="travel-list">
              {availableTravel.map((travel) => (
                <li key={travel.destination_id}>
                  {travel.name || "Destination"} :{" "}
                  {travel.approximate ? "≈ " : ""}
                  {Math.round(travel.duration_seconds! / 60)} min
                  {travel.best_mode
                    ? ` (${travel.best_mode === "walk" ? "marche" : "transport"})`
                    : ""}
                  {travel.partial ? " · partiel" : ""}
                  {travelEstimationSummary(travel) && (
                    <small className="muted">
                      <br />
                      {travelEstimationSummary(travel)}
                    </small>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p>Temps de trajet indisponibles.</p>
          )}
        </div>
      </div>
      <button
        type="button"
        className="primary"
        onClick={() => onOpen(property.id)}
      >
        <span className="map-summary-open-full">Ouvrir et modifier</span>
        <span className="map-summary-open-compact">Voir la fiche</span>
      </button>
    </article>
  );
}

export function MapLegend({ statuses }: { statuses: Status[] }) {
  return (
    <section className="map-legend" aria-labelledby="map-legend-title">
      <h3 id="map-legend-title">Légende de la carte</h3>
      <ul>
        {statuses
          .filter((status) => status.active)
          .map((status) => (
            <li key={status.code}>
              <StatusBadge label={status.label} color={status.color} />
            </li>
          ))}
      </ul>
      <p>
        Cercle pointillé : zone d’incertitude de la localisation. Un bien sans
        localisation n’apparaît pas sur la carte. Les libellés de statut sont
        toujours affichés en texte.
      </p>
    </section>
  );
}

export function MapKeyboardList({
  properties,
  selectedId,
  onSelect,
}: {
  properties: Property[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const located = properties.filter((property) => property.location);
  return (
    <details className="map-keyboard-list">
      <summary>Accès clavier aux résumés des biens cartographiés</summary>
      {located.length === 0 ? (
        <p>Aucun bien localisé dans le résultat filtré.</p>
      ) : (
        <ul>
          {located.map((property) => (
            <li key={property.id}>
              <button
                type="button"
                aria-pressed={selectedId === property.id}
                onClick={() => onSelect(property.id)}
              >
                #{property.numeric_id} — {property.address_label} ·{" "}
                {property.status_label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
