import type { FormEvent } from "react";
import {
  authorLabels,
  locationEvidenceLabels,
  locationPrecisionLabels,
  locationStatusLabels,
} from "../shared/labels";
import type {
  LocationEvidence,
  LocationPrecision,
  PropertyDetail,
  PropertyLocation,
} from "../shared/types";

export interface ReviewState {
  radius: string;
  validated: string;
  verified: boolean;
  address: string;
  latitude: string;
  longitude: string;
  precision: LocationPrecision;
  sourceReference: string;
  reason: string;
  reported: string;
}

export function defaultReview(location: PropertyLocation): ReviewState {
  return {
    radius: location.uncertainty_radius_m?.toString() ?? "",
    validated: "",
    verified: false,
    address: location.normalized_address,
    latitude: location.latitude.toString(),
    longitude: location.longitude.toString(),
    precision: location.precision,
    sourceReference: location.source_reference ?? "",
    reason: location.reason,
    reported: location.reported_confidence?.toString() ?? "",
  };
}

interface LocationReviewCardProps {
  property: PropertyDetail;
  location: PropertyLocation;
  reviewState: ReviewState;
  busy: boolean;
  onUpdate: (patch: Partial<ReviewState>) => void;
  onReview: (action: "accept" | "reject" | "modify") => void;
}

export function LocationReviewCard({
  property,
  location,
  reviewState,
  busy,
  onUpdate,
  onReview,
}: LocationReviewCardProps) {
  const evidenceHref = (evidence: LocationEvidence): string | null => {
    if (evidence.type === "listing") {
      return (
        property.urls.find((url) => url.id === evidence.reference)?.url ?? null
      );
    }
    if (evidence.type === "observation") {
      return (
        property.listing_observations.find(
          (observation) => observation.id === evidence.reference,
        )?.url ?? null
      );
    }
    return (
      property.photos.find((photo) => photo.id === evidence.reference)?.url ??
      null
    );
  };

  const modify = (event: FormEvent) => {
    event.preventDefault();
    onReview("modify");
  };

  return (
    <article className="card compact">
      <strong>
        {locationStatusLabels[location.status]} ·{" "}
        {locationPrecisionLabels[location.precision]} ·{" "}
        {authorLabels[location.author]}
      </strong>
      <p>{location.normalized_address}</p>
      <p>
        Rayon : {location.uncertainty_radius_m ?? "à préciser"} m
        <br />
        {location.validated_confidence === null ? (
          <>
            <strong>Score déclaré, non validé</strong> :{" "}
            {location.reported_confidence ?? "—"}
          </>
        ) : (
          <>
            Score déclaré : {location.reported_confidence ?? "—"} · Score validé
            utilisateur : {location.validated_confidence}
          </>
        )}
      </p>
      <p>{location.reason}</p>
      <details className="technical-details">
        <summary>Coordonnées et informations techniques</summary>
        <p>
          {location.latitude}, {location.longitude} · Créée le{" "}
          {new Date(location.created_at).toLocaleString("fr-FR")} ·{" "}
          {location.id}
        </p>
      </details>
      {location.evidence.length > 0 && (
        <details className="evidence-details">
          <summary>Preuves associées ({location.evidence.length})</summary>
          <ul>
            {location.evidence.map((evidence) => {
              const href = evidenceHref(evidence);
              const label = locationEvidenceLabels[evidence.type];
              return (
                <li key={`${evidence.type}:${evidence.reference}`}>
                  {href ? (
                    <a href={href} target="_blank" rel="noreferrer nofollow">
                      {label}
                    </a>
                  ) : (
                    <span>{label}</span>
                  )}
                  {evidence.detail ? <p>{evidence.detail}</p> : null}
                  <small>{evidence.reference}</small>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {location.status === "proposed" && (
        <details className="proposal-review">
          <summary>Revoir cette proposition</summary>
          <form onSubmit={modify} className="stack-form">
            <div className="form-grid">
              <label className="full-field">
                Adresse corrigée
                <input
                  required
                  maxLength={500}
                  value={reviewState.address}
                  onChange={(event) =>
                    onUpdate({ address: event.target.value })
                  }
                />
              </label>
              <label>
                Latitude
                <input
                  required
                  type="number"
                  min="-90"
                  max="90"
                  step="any"
                  value={reviewState.latitude}
                  onChange={(event) =>
                    onUpdate({ latitude: event.target.value })
                  }
                />
              </label>
              <label>
                Longitude
                <input
                  required
                  type="number"
                  min="-180"
                  max="180"
                  step="any"
                  value={reviewState.longitude}
                  onChange={(event) =>
                    onUpdate({ longitude: event.target.value })
                  }
                />
              </label>
              <label>
                Rayon d’incertitude (m)
                <input
                  required
                  type="number"
                  min="1"
                  step="1"
                  value={reviewState.radius}
                  onChange={(event) => onUpdate({ radius: event.target.value })}
                />
              </label>
              <label>
                Précision
                <select
                  value={reviewState.precision}
                  onChange={(event) =>
                    onUpdate({
                      precision: event.target.value as LocationPrecision,
                    })
                  }
                >
                  <option value="manual">Manuelle</option>
                  <option value="rooftop">Toit</option>
                  <option value="interpolated">Interpolée</option>
                  <option value="approximate">Approximative</option>
                </select>
              </label>
              <label>
                Référence source
                <input
                  maxLength={500}
                  value={reviewState.sourceReference}
                  onChange={(event) =>
                    onUpdate({ sourceReference: event.target.value })
                  }
                />
              </label>
              <label>
                Score déclaré (0–1)
                <input
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  value={reviewState.reported}
                  onChange={(event) =>
                    onUpdate({ reported: event.target.value })
                  }
                />
              </label>
              <label className="full-field">
                Motif de la correction
                <input
                  required
                  maxLength={1000}
                  value={reviewState.reason}
                  onChange={(event) => onUpdate({ reason: event.target.value })}
                />
              </label>
            </div>
            <button type="submit" disabled={busy}>
              Enregistrer la correction
            </button>
          </form>
          <div className="proposal-review">
            <p className="muted">
              L’acceptation est séparée. Seul le rayon ci-dessus est repris
              directement ; enregistrez d’abord les autres corrections.
            </p>
            <div className="form-grid three">
              <label>
                Score validé utilisateur
                <input
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  value={reviewState.validated}
                  onChange={(event) =>
                    onUpdate({ validated: event.target.value })
                  }
                />
              </label>
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={reviewState.verified}
                  onChange={(event) =>
                    onUpdate({ verified: event.target.checked })
                  }
                />
                Position vérifiée manuellement
              </label>
            </div>
            <div className="button-row">
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={() => onReview("accept")}
              >
                Accepter cette adresse
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onReview("reject")}
              >
                Refuser cette adresse
              </button>
            </div>
          </div>
        </details>
      )}
    </article>
  );
}
