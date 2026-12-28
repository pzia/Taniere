import { useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage } from "../api";
import type { BedroomStatus, PropertyDetail, Status } from "../shared/types";

interface PropertyCoreFormProps {
  property: PropertyDetail | null;
  statuses: Status[];
  onSaved: (property: PropertyDetail) => void | Promise<void>;
  onCancel?: () => void;
}

interface CoreState {
  status_code: string;
  address_label: string;
  price_eur: string;
  surface_m2: string;
  bedrooms: string;
  bedrooms_status: BedroomStatus;
  service_rooms: string;
  convertible_rooms: string;
  living_room_m2: string;
  ceiling_height_m: string;
  building_year: string;
  description: string;
  user_notes: string;
  agent_notes: string;
  urls: string;
}

function initialState(
  property: PropertyDetail | null,
  statuses: Status[],
): CoreState {
  return {
    status_code:
      property?.status_code ??
      statuses.find((status) => status.active && status.is_candidate)?.code ??
      "to_visit",
    address_label: property?.address_label ?? "",
    price_eur: property?.price_eur.toString() ?? "",
    surface_m2: property?.surface_m2.toString() ?? "",
    bedrooms: property?.bedrooms?.toString() ?? "",
    bedrooms_status: property?.bedrooms_status ?? "unknown",
    service_rooms: property?.service_rooms?.toString() ?? "",
    convertible_rooms: property?.convertible_rooms?.toString() ?? "",
    living_room_m2: property?.living_room_m2?.toString() ?? "",
    ceiling_height_m: property?.ceiling_height_m?.toString() ?? "",
    building_year: property?.building_year?.toString() ?? "",
    description: property?.description ?? "",
    user_notes: property?.user_notes ?? "",
    agent_notes: property?.agent_notes ?? "",
    urls: property?.urls.map((url) => url.url).join("\n") ?? "",
  };
}

function nullableNumber(value: string): number | null {
  return value.trim() === "" ? null : Number(value);
}

export function PropertyCoreForm({
  property,
  statuses,
  onSaved,
  onCancel,
}: PropertyCoreFormProps) {
  const [form, setForm] = useState<CoreState>(() =>
    initialState(property, statuses),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const update = <K extends keyof CoreState>(key: K, value: CoreState[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const body = {
      ...(property ? { version: property.version } : {}),
      status_code: form.status_code,
      address_label: form.address_label,
      price_eur: Number(form.price_eur),
      surface_m2: Number(form.surface_m2),
      bedrooms: nullableNumber(form.bedrooms),
      bedrooms_status: form.bedrooms_status,
      service_rooms: nullableNumber(form.service_rooms),
      convertible_rooms: nullableNumber(form.convertible_rooms),
      living_room_m2: nullableNumber(form.living_room_m2),
      ceiling_height_m: nullableNumber(form.ceiling_height_m),
      building_year: nullableNumber(form.building_year),
      description: form.description || null,
      user_notes: form.user_notes,
      agent_notes: form.agent_notes,
      urls: form.urls
        .split(/\n/)
        .map((url) => url.trim())
        .filter(Boolean),
    };
    try {
      const result = property
        ? await api<{ property: PropertyDetail }>(
            `/api/properties/${property.id}`,
            { method: "PATCH", body },
          )
        : await api<{ property: PropertyDetail }>("/api/properties", {
            method: "POST",
            body,
          });
      await onSaved(result.property);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="stack-form">
      <div className="form-grid">
        <label>
          Adresse
          <input
            required
            maxLength={500}
            value={form.address_label}
            onChange={(event) => update("address_label", event.target.value)}
          />
        </label>
        <label>
          Statut
          <select
            value={form.status_code}
            onChange={(event) => update("status_code", event.target.value)}
          >
            {statuses
              .filter(
                (status) =>
                  status.active || status.code === property?.status_code,
              )
              .map((status) => (
                <option key={status.code} value={status.code}>
                  {status.label}
                </option>
              ))}
          </select>
        </label>
        <label>
          Prix arbitré (€)
          <input
            required
            type="number"
            min="1"
            step="1"
            value={form.price_eur}
            onChange={(event) => update("price_eur", event.target.value)}
          />
        </label>
        <label>
          Surface arbitrée (m²)
          <input
            required
            type="number"
            min="0.01"
            step="0.01"
            value={form.surface_m2}
            onChange={(event) => update("surface_m2", event.target.value)}
          />
        </label>
        <label>
          Statut des chambres
          <select
            value={form.bedrooms_status}
            onChange={(event) => {
              const status = event.target.value as BedroomStatus;
              setForm((current) => ({
                ...current,
                bedrooms_status: status,
                bedrooms: status === "unknown" ? "" : current.bedrooms,
              }));
            }}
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
            step="1"
            disabled={form.bedrooms_status === "unknown"}
            required={
              form.bedrooms_status === "confirmed" ||
              form.bedrooms_status === "approximate"
            }
            value={form.bedrooms}
            onChange={(event) => update("bedrooms", event.target.value)}
          />
          <small>Zéro = vrai studio. Inconnu reste vide, jamais zéro.</small>
        </label>
        <label>
          Chambres de service
          <input
            type="number"
            min="0"
            step="1"
            value={form.service_rooms}
            onChange={(event) => update("service_rooms", event.target.value)}
          />
        </label>
        <label>
          Pièces convertibles
          <input
            type="number"
            min="0"
            step="1"
            value={form.convertible_rooms}
            onChange={(event) =>
              update("convertible_rooms", event.target.value)
            }
          />
        </label>
        <label>
          Salon (m²)
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={form.living_room_m2}
            onChange={(event) => update("living_room_m2", event.target.value)}
          />
        </label>
        <label>
          Hauteur sous plafond (m)
          <input
            type="number"
            min="0.01"
            step="0.01"
            value={form.ceiling_height_m}
            onChange={(event) => update("ceiling_height_m", event.target.value)}
          />
        </label>
        <label>
          Année de construction
          <input
            type="number"
            min="1000"
            max="3000"
            step="1"
            value={form.building_year}
            onChange={(event) => update("building_year", event.target.value)}
          />
        </label>
      </div>
      <label>
        Description
        <textarea
          rows={4}
          maxLength={20_000}
          value={form.description}
          onChange={(event) => update("description", event.target.value)}
        />
      </label>
      <label>
        URL d’annonces (une par ligne, 20 maximum)
        <textarea
          rows={3}
          value={form.urls}
          onChange={(event) => update("urls", event.target.value)}
        />
        <small>
          Réordonner conserve le suivi. Une URL avec observations ne peut pas
          être retirée.
        </small>
      </label>
      <div className="form-grid">
        <label>
          Notes utilisateur
          <textarea
            rows={5}
            maxLength={10_000}
            value={form.user_notes}
            onChange={(event) => update("user_notes", event.target.value)}
          />
          <small>
            Modifiables ici uniquement ; lisibles par l’agent, absentes de
            l’export.
          </small>
        </label>
        <label>
          Notes agent
          <textarea
            rows={5}
            maxLength={10_000}
            value={form.agent_notes}
            onChange={(event) => update("agent_notes", event.target.value)}
          />
          <small>
            Dernier auteur : {property?.agent_notes_last_writer ?? "user"} ·
            absentes de l’export.
          </small>
        </label>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
          {error.includes("version") && property
            ? " Rechargez la fiche avant de réessayer."
            : ""}
        </p>
      )}
      <div className="button-row form-actions">
        <button type="submit" className="primary" disabled={busy}>
          {busy
            ? "Enregistrement…"
            : property
              ? "Enregistrer la fiche"
              : "Créer la fiche"}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel}>
            Annuler
          </button>
        )}
      </div>
    </form>
  );
}
