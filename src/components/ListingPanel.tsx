import { useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage } from "../api";
import {
  authorLabels,
  availabilityStatusLabels,
  bedroomStatusLabels,
  linkStatusLabels,
} from "../shared/labels";
import type {
  AvailabilityStatus,
  BedroomStatus,
  LinkStatus,
  PropertyDetail,
} from "../shared/types";
import { PropertyPhotosPanel } from "./PropertyPhotosPanel";

interface ListingPanelProps {
  property: PropertyDetail;
  onChanged: (property: PropertyDetail) => void | Promise<void>;
}

export function ListingPanel({ property, onChanged }: ListingPanelProps) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [verifiedAt, setVerifiedAt] = useState(() =>
    new Date().toISOString().slice(0, 16),
  );
  const [linkStates, setLinkStates] = useState<
    Record<
      string,
      { link_status: LinkStatus; availability: AvailabilityStatus }
    >
  >(() =>
    Object.fromEntries(
      property.urls.map((url) => [
        url.id,
        { link_status: url.link_status, availability: url.availability },
      ]),
    ),
  );
  const [observation, setObservation] = useState({
    url: property.urls[0]?.url ?? "",
    price_eur: "",
    surface_m2: "",
    bedrooms: "",
    bedrooms_status: "unknown" as BedroomStatus,
    service_rooms: "",
    convertible_rooms: "",
    living_room_m2: "",
    source: "",
    source_reference: "",
  });

  const verify = async (urlId: string) => {
    setBusy(true);
    setError("");
    try {
      const state = linkStates[urlId] ?? {
        link_status: "unknown",
        availability: "unknown",
      };
      const result = await api<{ property: PropertyDetail }>(
        `/api/property-urls/${urlId}/verify`,
        {
          method: "POST",
          body: {
            version: property.version,
            link_status: state.link_status,
            availability: state.availability,
            verified_at: new Date(verifiedAt).toISOString(),
          },
        },
      );
      await onChanged(result.property);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const addObservation = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const number = (value: string) => (value === "" ? null : Number(value));
    try {
      const result = await api<{ property: PropertyDetail }>(
        `/api/properties/${property.id}/listing-observations`,
        {
          method: "POST",
          body: {
            version: property.version,
            url: observation.url,
            observed_at: new Date().toISOString(),
            price_eur: number(observation.price_eur),
            surface_m2: number(observation.surface_m2),
            bedrooms: number(observation.bedrooms),
            bedrooms_status: observation.bedrooms_status,
            service_rooms: number(observation.service_rooms),
            convertible_rooms: number(observation.convertible_rooms),
            living_room_m2: number(observation.living_room_m2),
            source: observation.source,
            source_reference: observation.source_reference || null,
          },
        },
      );
      await onChanged(result.property);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-form">
      <section>
        <h3>Liens d’annonces</h3>
        <p className="muted">
          Suivi saisi manuellement, sans scraping automatique. Toute
          vérification incrémente la version de la fiche.
        </p>
        <label>
          Date de vérification
          <input
            type="datetime-local"
            value={verifiedAt}
            onChange={(event) => setVerifiedAt(event.target.value)}
          />
        </label>
        <div className="card-list">
          {property.urls.map((url) => {
            const state = linkStates[url.id] ?? {
              link_status: url.link_status,
              availability: url.availability,
            };
            return (
              <article key={url.id} className="card compact">
                <a href={url.url} target="_blank" rel="noreferrer nofollow">
                  {url.url}
                </a>
                <p>
                  État : <strong>{linkStatusLabels[url.link_status]}</strong> ·
                  Disponibilité :{" "}
                  <strong>{availabilityStatusLabels[url.availability]}</strong>
                  <br />
                  Dernière vérification :{" "}
                  {url.last_verified_at
                    ? new Date(url.last_verified_at).toLocaleString("fr-FR")
                    : "jamais"}
                </p>
                <div className="form-grid three">
                  <label>
                    État du lien
                    <select
                      value={state.link_status}
                      onChange={(event) =>
                        setLinkStates((current) => ({
                          ...current,
                          [url.id]: {
                            ...state,
                            link_status: event.target.value as LinkStatus,
                          },
                        }))
                      }
                    >
                      {(Object.keys(linkStatusLabels) as LinkStatus[]).map(
                        (value) => (
                          <option key={value} value={value}>
                            {linkStatusLabels[value]}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <label>
                    Disponibilité
                    <select
                      value={state.availability}
                      onChange={(event) =>
                        setLinkStates((current) => ({
                          ...current,
                          [url.id]: {
                            ...state,
                            availability: event.target
                              .value as AvailabilityStatus,
                          },
                        }))
                      }
                    >
                      {(
                        Object.keys(
                          availabilityStatusLabels,
                        ) as AvailabilityStatus[]
                      ).map((value) => (
                        <option key={value} value={value}>
                          {availabilityStatusLabels[value]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => verify(url.id)}
                  >
                    Enregistrer la vérification
                  </button>
                </div>
              </article>
            );
          })}
          {property.urls.length === 0 && (
            <p>
              Ajoutez une URL dans les détails techniques pour commencer le
              suivi.
            </p>
          )}
        </div>
      </section>

      <PropertyPhotosPanel
        key={`photos-${property.version}`}
        property={property}
        onChanged={onChanged}
      />

      <section>
        <h3>Nouvelle observation sourcée</h3>
        <form onSubmit={addObservation} className="stack-form">
          <div className="form-grid">
            <label>
              Annonce
              <select
                required
                value={observation.url}
                onChange={(event) =>
                  setObservation((current) => ({
                    ...current,
                    url: event.target.value,
                  }))
                }
              >
                <option value="" disabled>
                  Choisir une URL
                </option>
                {property.urls.map((url) => (
                  <option key={url.id} value={url.url}>
                    {url.url}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Source
              <input
                required
                maxLength={80}
                value={observation.source}
                onChange={(event) =>
                  setObservation((current) => ({
                    ...current,
                    source: event.target.value,
                  }))
                }
                placeholder="Nom de l’annonce ou du fournisseur"
              />
            </label>
            <label>
              Référence source
              <input
                maxLength={500}
                value={observation.source_reference}
                onChange={(event) =>
                  setObservation((current) => ({
                    ...current,
                    source_reference: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Prix observé (€)
              <input
                type="number"
                min="1"
                value={observation.price_eur}
                onChange={(event) =>
                  setObservation((current) => ({
                    ...current,
                    price_eur: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Surface observée (m²)
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={observation.surface_m2}
                onChange={(event) =>
                  setObservation((current) => ({
                    ...current,
                    surface_m2: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Statut des chambres
              <select
                value={observation.bedrooms_status}
                onChange={(event) =>
                  setObservation((current) => ({
                    ...current,
                    bedrooms_status: event.target.value as BedroomStatus,
                    bedrooms:
                      event.target.value === "unknown" ? "" : current.bedrooms,
                  }))
                }
              >
                <option value="unknown">Inconnu</option>
                <option value="confirmed">Confirmé</option>
                <option value="approximate">Approximatif</option>
                <option value="disputed">Contesté</option>
              </select>
            </label>
            <label>
              Vraies chambres
              <input
                type="number"
                min="0"
                disabled={observation.bedrooms_status === "unknown"}
                value={observation.bedrooms}
                onChange={(event) =>
                  setObservation((current) => ({
                    ...current,
                    bedrooms: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Chambres de service
              <input
                type="number"
                min="0"
                value={observation.service_rooms}
                onChange={(event) =>
                  setObservation((current) => ({
                    ...current,
                    service_rooms: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Pièces convertibles
              <input
                type="number"
                min="0"
                value={observation.convertible_rooms}
                onChange={(event) =>
                  setObservation((current) => ({
                    ...current,
                    convertible_rooms: event.target.value,
                  }))
                }
              />
            </label>
            <label>
              Salon observé (m²)
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={observation.living_room_m2}
                onChange={(event) =>
                  setObservation((current) => ({
                    ...current,
                    living_room_m2: event.target.value,
                  }))
                }
              />
            </label>
          </div>
          <button
            type="submit"
            className="primary"
            disabled={busy || !observation.url}
          >
            Ajouter l’observation sans écraser le noyau
          </button>
        </form>
      </section>

      <section>
        <h3>Historique des valeurs concurrentes</h3>
        <div className="card-list">
          {property.listing_observations.map((item) => (
            <article key={item.id} className="card compact">
              <strong>
                {new Date(item.observed_at).toLocaleString("fr-FR")} ·{" "}
                {item.source}
              </strong>
              <a href={item.url} target="_blank" rel="noreferrer nofollow">
                {item.url}
              </a>
              <p>
                Prix : {item.price_eur ?? "inconnu"} € · Surface :{" "}
                {item.surface_m2 ?? "inconnue"} m² · Salon :{" "}
                {item.living_room_m2 ?? "inconnu"} m²
                <br />
                Chambre(s) : {item.bedrooms ?? "non arbitrée"} (
                {bedroomStatusLabels[item.bedrooms_status]}) · Service :{" "}
                {item.service_rooms ?? "inconnu"} · Convertibles :{" "}
                {item.convertible_rooms ?? "inconnu"}
                <br />
                Auteur : {authorLabels[item.author]} · Confiance :{" "}
                {item.confidence ?? "non renseignée"} · Réf. :{" "}
                {item.source_reference ?? "—"}
              </p>
            </article>
          ))}
          {property.listing_observations.length === 0 && (
            <p>
              Aucune observation. Les valeurs du noyau ne sont pas un historique
              d’annonce.
            </p>
          )}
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
