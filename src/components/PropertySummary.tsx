import { useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage } from "../api";
import { syntheticDescription } from "../shared/property-summary";
import type { PropertyDetail, Status } from "../shared/types";
import { CoverPhoto } from "./CoverPhoto";
import { PropertyPhotosPanel } from "./PropertyPhotosPanel";
import { StatusBadge } from "./StatusBadge";

export function PropertySummary({
  property,
  statuses,
  onChanged,
}: {
  property: PropertyDetail;
  statuses: Status[];
  onChanged: (property: PropertyDetail) => void | Promise<void>;
}) {
  const [status, setStatus] = useState(property.status_code);
  const [notes, setNotes] = useState(property.user_notes);
  const [photoId, setPhotoId] = useState(property.cover_photo?.id ?? "");
  const [busy, setBusy] = useState<"status" | "notes" | "photo" | null>(null);
  const [error, setError] = useState("");
  const cover = property.photos.find((photo) => photo.id === photoId) ?? null;
  const coverListing = property.urls.find(
    (url) => url.id === property.cover_photo?.url_id,
  );

  const save = async (kind: "status" | "notes" | "photo", event: FormEvent) => {
    event.preventDefault();
    setBusy(kind);
    setError("");
    try {
      const result =
        kind === "photo"
          ? await api<{ property: PropertyDetail }>(
              `/api/properties/${property.id}/photo-selection`,
              {
                method: "PATCH",
                body: { photo_id: photoId, version: property.version },
              },
            )
          : await api<{ property: PropertyDetail }>(
              `/api/properties/${property.id}`,
              {
                method: "PATCH",
                body:
                  kind === "status"
                    ? { status_code: status, version: property.version }
                    : { user_notes: notes, version: property.version },
              },
            );
      await onChanged(result.property);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack-form property-summary">
      <section className="summary-highlight" aria-labelledby="summary-title">
        <CoverPhoto photo={property.cover_photo} className="summary-cover" />
        <div className="stack-form">
          <div>
            <h3 id="summary-title">Synthèse du bien</h3>
            <StatusBadge
              label={property.status_label}
              color={property.status_color}
            />
          </div>
          <p className="summary-description">
            {syntheticDescription(property)}
          </p>
          <details>
            <summary>Description complète</summary>
            <p className="preserve-lines">
              {property.description || "Description non renseignée"}
            </p>
          </details>
          {property.cover_photo && (
            <p className="muted">
              Photo choisie : {property.cover_photo.caption} · Source :{" "}
              {coverListing ? (
                <a
                  href={coverListing.url}
                  target="_blank"
                  rel="noreferrer nofollow"
                >
                  annonce associée
                </a>
              ) : property.cover_photo.author === "agent" ? (
                "apport agent approuvé"
              ) : (
                "apport utilisateur explicite"
              )}
            </p>
          )}
        </div>
      </section>

      <div className="summary-edit-grid">
        <form
          className="card stack-form"
          onSubmit={(event) => void save("status", event)}
        >
          <h3>Statut</h3>
          <label>
            Statut du bien
            <select
              value={status}
              onChange={(event) => setStatus(event.target.value)}
            >
              {statuses
                .filter(
                  (item) => item.active || item.code === property.status_code,
                )
                .map((item) => (
                  <option key={item.code} value={item.code}>
                    {item.label}
                  </option>
                ))}
            </select>
          </label>
          <button
            type="submit"
            className="primary"
            disabled={busy !== null || status === property.status_code}
          >
            Enregistrer le statut
          </button>
        </form>

        <form
          className="card stack-form"
          onSubmit={(event) => void save("notes", event)}
        >
          <h3>Notes utilisateur</h3>
          <p className="muted">
            Annotation privée, absente des exports et non modifiable par
            l’agent.
          </p>
          <label>
            Annotation du bien
            <textarea
              rows={5}
              maxLength={10_000}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className="primary"
            disabled={busy !== null || notes === property.user_notes}
          >
            Enregistrer les notes
          </button>
        </form>
      </div>

      <form
        className="card stack-form"
        onSubmit={(event) => void save("photo", event)}
      >
        <h3>Photo significative</h3>
        <p className="muted">
          Choisissez une photo déjà associée. Aucun scraping ni copie publique
          n’est effectué.
        </p>
        <label>
          Photo à mettre en avant
          <select
            required
            value={photoId}
            disabled={property.photos.length === 0}
            onChange={(event) => setPhotoId(event.target.value)}
          >
            {property.photos.length === 0 && (
              <option value="">Aucune photo associée</option>
            )}
            {property.photos.map((photo) => (
              <option key={photo.id} value={photo.id}>
                {photo.caption} · position {photo.position}
              </option>
            ))}
          </select>
        </label>
        {cover && (
          <p className="muted">
            Texte alternatif : {cover.caption} · Référence : {cover.id}
          </p>
        )}
        <button
          type="submit"
          className="primary"
          disabled={
            busy !== null || !photoId || photoId === property.cover_photo?.id
          }
        >
          Définir la photo significative
        </button>
      </form>

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      <details className="technical-details">
        <summary>Gérer les photos des annonces</summary>
        <PropertyPhotosPanel property={property} onChanged={onChanged} />
      </details>
    </div>
  );
}
