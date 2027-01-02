import { useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage } from "../api";
import type { PropertyDetail } from "../shared/types";
import { ListingPhotoDetectionPanel } from "./ListingPhotoDetectionPanel";

interface PropertyPhotosPanelProps {
  property: PropertyDetail;
  onChanged: (property: PropertyDetail) => void | Promise<void>;
}

export function PropertyPhotosPanel({
  property,
  onChanged,
}: PropertyPhotosPanelProps) {
  const [form, setForm] = useState({
    url_id: "",
    url: "",
    caption: "",
    position: "0",
  });
  const [photoId, setPhotoId] = useState(property.cover_photo?.id ?? "");
  const [busy, setBusy] = useState<"add" | "cover" | null>(null);
  const [error, setError] = useState("");
  const cover = property.photos.find((photo) => photo.id === photoId) ?? null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("add");
    setError("");
    try {
      const result = await api<{ property: PropertyDetail }>(
        `/api/properties/${property.id}/photos`,
        {
          method: "POST",
          body: {
            version: property.version,
            url_id: form.url_id || null,
            url: form.url,
            caption: form.caption,
            position: Number(form.position),
          },
        },
      );
      setForm({ url_id: "", url: "", caption: "", position: "0" });
      await onChanged(result.property);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  const selectCover = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("cover");
    setError("");
    try {
      const result = await api<{ property: PropertyDetail }>(
        `/api/properties/${property.id}/photo-selection`,
        {
          method: "PATCH",
          body: { photo_id: photoId, version: property.version },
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
    <section className="stack-form">
      <div>
        <h3>Gestion des photos</h3>
        <p className="muted">
          Ajoutez une URL HTTPS ou détectez les candidates de toutes les
          annonces après un clic explicite. Le texte alternatif et l’annonce
          source restent consultables dans l’application authentifiée, sans
          copie publique.
        </p>
      </div>
      <ListingPhotoDetectionPanel property={property} onChanged={onChanged} />
      <form onSubmit={submit} className="stack-form">
        <h3>Ajouter une photo manuellement</h3>
        <div className="form-grid">
          <label>
            Annonce source
            <select
              value={form.url_id}
              onChange={(event) =>
                setForm((state) => ({ ...state, url_id: event.target.value }))
              }
            >
              <option value="">Apport explicite sans annonce</option>
              {property.urls.map((url) => (
                <option key={url.id} value={url.id}>
                  {url.url}
                </option>
              ))}
            </select>
          </label>
          <label>
            URL HTTPS de la photo
            <input
              required
              type="url"
              pattern="https://.*"
              maxLength={1000}
              value={form.url}
              onChange={(event) =>
                setForm((state) => ({ ...state, url: event.target.value }))
              }
              placeholder="https://images.exemple/photo.jpg"
            />
          </label>
          <label>
            Texte alternatif
            <input
              required
              minLength={1}
              maxLength={500}
              value={form.caption}
              onChange={(event) =>
                setForm((state) => ({ ...state, caption: event.target.value }))
              }
            />
          </label>
          <label>
            Position
            <input
              required
              type="number"
              min="0"
              max="1000"
              step="1"
              value={form.position}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  position: event.target.value,
                }))
              }
            />
          </label>
        </div>
        <button type="submit" className="primary" disabled={busy !== null}>
          {busy === "add" ? "Association en cours…" : "Associer cette photo"}
        </button>
      </form>
      <section className="stack-form">
        <h3>Photos associées ({property.photos.length})</h3>
        <div className="card-list">
          {property.photos.map((photo) => {
            const listing = property.urls.find(
              (url) => url.id === photo.url_id,
            );
            return (
              <article key={photo.id} className="card compact">
                <a href={photo.url} target="_blank" rel="noreferrer nofollow">
                  {photo.caption ?? "Photo sans texte alternatif"}
                </a>
                <p className="muted">
                  Position {photo.position} · Ajoutée le{" "}
                  {new Date(photo.created_at).toLocaleString("fr-FR")}
                  {listing ? ` · Annonce : ${listing.url}` : ""}
                </p>
                <details className="technical-details">
                  <summary>Référence technique</summary>
                  <p>Photo {photo.id}</p>
                </details>
              </article>
            );
          })}
          {property.photos.length === 0 && (
            <p>Aucune photo associée pour ce bien.</p>
          )}
        </div>
      </section>
      <form onSubmit={selectCover} className="card stack-form">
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
            disabled={property.photos.length === 0 || busy !== null}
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
          {busy === "cover"
            ? "Enregistrement…"
            : "Définir la photo significative"}
        </button>
      </form>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
