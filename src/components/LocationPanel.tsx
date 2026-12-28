import { useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage } from "../api";
import type {
  GeocodeResult,
  LocationPrecision,
  PropertyDetail,
} from "../shared/types";

interface LocationPanelProps {
  property: PropertyDetail;
  onChanged: (property: PropertyDetail) => void | Promise<void>;
}

export function LocationPanel({ property, onChanged }: LocationPanelProps) {
  const current = property.location;
  const [form, setForm] = useState({
    normalized_address: current?.normalized_address ?? property.address_label,
    latitude: current?.latitude.toString() ?? "",
    longitude: current?.longitude.toString() ?? "",
    uncertainty_radius_m: current?.uncertainty_radius_m?.toString() ?? "",
    precision: current?.precision ?? ("manual" as LocationPrecision),
    source_reference: current?.source_reference ?? "",
    reason: "Correction manuelle de la localisation",
    reported_confidence: current?.reported_confidence?.toString() ?? "",
    validated_confidence: current?.validated_confidence?.toString() ?? "",
    verified_by_user: current?.verified_by_user ?? false,
  });
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [reviews, setReviews] = useState<
    Record<string, { radius: string; validated: string; verified: boolean }>
  >({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const number = (value: string) => (value === "" ? null : Number(value));

  const search = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await api<{ results: GeocodeResult[] }>(
        `/api/geocode/search?q=${encodeURIComponent(query)}`,
      );
      setResults(response.results);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await api<{ property: PropertyDetail }>(
        `/api/properties/${property.id}/locations`,
        {
          method: "POST",
          body: {
            version: property.version,
            normalized_address: form.normalized_address,
            latitude: Number(form.latitude),
            longitude: Number(form.longitude),
            uncertainty_radius_m: number(form.uncertainty_radius_m),
            precision: form.precision,
            source: "user",
            source_reference: form.source_reference || null,
            reason: form.reason,
            reported_confidence: number(form.reported_confidence),
            validated_confidence: number(form.validated_confidence),
            verified_by_user: form.verified_by_user,
          },
        },
      );
      await onChanged(response.property);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const review = async (locationId: string, action: "accept" | "reject") => {
    setBusy(true);
    setError("");
    const state = reviews[locationId] ?? {
      radius: "",
      validated: "",
      verified: false,
    };
    try {
      const response = await api<{ property: PropertyDetail }>(
        `/api/property-locations/${locationId}/review`,
        {
          method: "POST",
          body: {
            version: property.version,
            action,
            uncertainty_radius_m: number(state.radius),
            validated_confidence: number(state.validated),
            verified_by_user: state.verified,
            review_note:
              action === "accept"
                ? "Proposition acceptée manuellement"
                : "Proposition rejetée manuellement",
          },
        },
      );
      await onChanged(response.property);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-form">
      <section>
        <h3>Géocodage PRIM</h3>
        <div className="button-row">
          <label className="grow">
            Adresse à rechercher
            <input
              value={query}
              minLength={3}
              maxLength={200}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={busy || query.trim().length < 3}
            onClick={search}
          >
            Rechercher
          </button>
        </div>
        <div className="card-list">
          {results.map((result) => (
            <button
              type="button"
              className="card compact text-left"
              key={result.id}
              onClick={() =>
                setForm((state) => ({
                  ...state,
                  normalized_address: result.label,
                  latitude: result.latitude.toString(),
                  longitude: result.longitude.toString(),
                  precision: result.precision,
                  source_reference: result.source_reference ?? "",
                  reported_confidence: result.confidence?.toString() ?? "",
                }))
              }
            >
              {result.label} · {result.latitude.toFixed(5)},{" "}
              {result.longitude.toFixed(5)} · {result.precision}
            </button>
          ))}
        </div>
      </section>

      <form onSubmit={submit} className="stack-form">
        <h3>Nouvelle localisation courante manuelle</h3>
        <p className="muted">
          Elle devient courante, historise l’ancienne, clôt les propositions et
          invalide les anciens temps. Le rayon ne change pas les calculs.
        </p>
        <div className="form-grid">
          <label>
            Adresse normalisée
            <input
              required
              maxLength={500}
              value={form.normalized_address}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  normalized_address: event.target.value,
                }))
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
              value={form.latitude}
              onChange={(event) =>
                setForm((state) => ({ ...state, latitude: event.target.value }))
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
              value={form.longitude}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  longitude: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Rayon d’incertitude (m)
            <input
              required
              type="number"
              min="0"
              step="1"
              value={form.uncertainty_radius_m}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  uncertainty_radius_m: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Précision
            <select
              value={form.precision}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  precision: event.target.value as LocationPrecision,
                }))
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
              value={form.source_reference ?? ""}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  source_reference: event.target.value,
                }))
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
              value={form.reported_confidence}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  reported_confidence: event.target.value,
                }))
              }
            />
          </label>
          <label>
            Score validé utilisateur (0–1)
            <input
              type="number"
              min="0"
              max="1"
              step="0.01"
              value={form.validated_confidence}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  validated_confidence: event.target.value,
                }))
              }
            />
          </label>
          <label className="full-field">
            Motif
            <input
              required
              maxLength={1000}
              value={form.reason}
              onChange={(event) =>
                setForm((state) => ({ ...state, reason: event.target.value }))
              }
            />
          </label>
          <label className="checkbox full-field">
            <input
              type="checkbox"
              checked={form.verified_by_user}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  verified_by_user: event.target.checked,
                }))
              }
            />
            Position vérifiée manuellement (obligatoire pour un rayon nul, avec
            précision manuelle)
          </label>
        </div>
        <button type="submit" className="primary" disabled={busy}>
          Créer cette version courante
        </button>
      </form>

      <section>
        <h3>Propositions et historique</h3>
        <div className="card-list">
          {property.locations.map((location) => {
            const reviewState = reviews[location.id] ?? {
              radius: location.uncertainty_radius_m?.toString() ?? "",
              validated: "",
              verified: false,
            };
            return (
              <article key={location.id} className="card compact">
                <strong>
                  {location.status} · {location.precision} · {location.author}
                </strong>
                <p>
                  {location.normalized_address}
                  <br />
                  {location.latitude}, {location.longitude} · Rayon :{" "}
                  {location.uncertainty_radius_m ?? "à préciser"} m<br />
                  Score déclaré : {location.reported_confidence ?? "—"}{" "}
                  {location.validated_confidence === null && "(non validé)"} ·
                  Score validé : {location.validated_confidence ?? "—"}
                  <br />
                  {location.reason} ·{" "}
                  {new Date(location.created_at).toLocaleString("fr-FR")}
                </p>
                {location.status === "proposed" && (
                  <div className="proposal-review">
                    <div className="form-grid three">
                      <label>
                        Rayon avant acceptation
                        <input
                          type="number"
                          min="0"
                          value={reviewState.radius}
                          onChange={(event) =>
                            setReviews((state) => ({
                              ...state,
                              [location.id]: {
                                ...reviewState,
                                radius: event.target.value,
                              },
                            }))
                          }
                        />
                      </label>
                      <label>
                        Score validé
                        <input
                          type="number"
                          min="0"
                          max="1"
                          step="0.01"
                          value={reviewState.validated}
                          onChange={(event) =>
                            setReviews((state) => ({
                              ...state,
                              [location.id]: {
                                ...reviewState,
                                validated: event.target.value,
                              },
                            }))
                          }
                        />
                      </label>
                      <label className="checkbox">
                        <input
                          type="checkbox"
                          checked={reviewState.verified}
                          onChange={(event) =>
                            setReviews((state) => ({
                              ...state,
                              [location.id]: {
                                ...reviewState,
                                verified: event.target.checked,
                              },
                            }))
                          }
                        />{" "}
                        Vérifiée manuellement
                      </label>
                    </div>
                    <div className="button-row">
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() => review(location.id, "accept")}
                      >
                        Accepter
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => review(location.id, "reject")}
                      >
                        Rejeter
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </section>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
