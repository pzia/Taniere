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
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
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
      setBusy(false);
    }
  };

  return (
    <section className="stack-form">
      <div>
        <h3>Photos explicitement associées</h3>
        <p className="muted">
          Ajoutez une URL HTTPS ou détectez des candidates après un clic
          explicite. Le texte alternatif et l’annonce source restent
          consultables dans l’application authentifiée, sans copie publique.
        </p>
      </div>
      <ListingPhotoDetectionPanel property={property} onChanged={onChanged} />
      <form onSubmit={submit} className="stack-form">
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
        <button type="submit" className="primary" disabled={busy}>
          Associer cette photo
        </button>
      </form>
      <div className="card-list">
        {property.photos.map((photo) => {
          const listing = property.urls.find((url) => url.id === photo.url_id);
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
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
