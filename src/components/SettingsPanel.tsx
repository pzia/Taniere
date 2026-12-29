import { useCallback, useEffect, useId, useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage } from "../api";
import {
  ACCESSIBLE_TEXT_CONTRAST,
  accessibleStatusColor,
  contrastRatio,
  normalizeColor,
} from "../shared/colors";
import {
  metadataLabel,
  metadataStateLabels,
  metadataTypeLabels,
  travelJobStatusLabels,
} from "../shared/labels";
import { DEFAULT_TRAVEL_CONTEXT } from "../shared/travel-context";
import type { AgentKeyMetadata } from "../worker/auth";
import { BusinessActionsPanel } from "./BusinessActionsPanel";
import { StatusBadge } from "./StatusBadge";
import { Tabs, tabId, tabPanelId } from "./Tabs";
import type { TabItem } from "./Tabs";
import type {
  Destination,
  GeocodeResult,
  MetadataDefinition,
  MetadataType,
  Status,
  TravelJob,
} from "../shared/types";

interface SettingsPanelProps {
  statuses: Status[];
  definitions: MetadataDefinition[];
  destinations: Destination[];
  jobs: TravelJob[];
  onReferenceChanged: () => void | Promise<void>;
  onClose: () => void;
}

type SettingsTab =
  | "destinations"
  | "statuses"
  | "metadata"
  | "actions"
  | "travel"
  | "prim"
  | "access";

export function SettingsPanel({
  statuses,
  definitions,
  destinations,
  jobs,
  onReferenceChanged,
  onClose,
}: SettingsPanelProps) {
  const [tab, setTab] = useState<SettingsTab>("destinations");
  const tabsId = useId();
  const items: Array<TabItem<SettingsTab>> = [
    { id: "destinations", label: "Destinations" },
    { id: "statuses", label: "Statuts" },
    { id: "metadata", label: "Métadonnées" },
    { id: "actions", label: "Actions métiers" },
    { id: "travel", label: "Trajets" },
    { id: "prim", label: "Clé PRIM" },
    { id: "access", label: "Accès MCP" },
  ];
  return (
    <section className="settings-panel">
      <header className="section-header">
        <div>
          <h2>Configuration</h2>
          <p className="muted">
            Administration mono-utilisateur, sans secret dans le stockage
            navigateur.
          </p>
        </div>
        <button type="button" onClick={onClose}>
          Retour aux biens
        </button>
      </header>
      <Tabs
        idPrefix={tabsId}
        label="Configuration"
        items={items}
        value={tab}
        onChange={setTab}
      />
      <div
        className="settings-tab-panel"
        role="tabpanel"
        id={tabPanelId(tabsId)}
        aria-labelledby={tabId(tabsId, tab)}
        tabIndex={0}
      >
        {tab === "destinations" && (
          <DestinationsSection
            destinations={destinations}
            onChanged={onReferenceChanged}
          />
        )}
        {tab === "statuses" && (
          <StatusesSection statuses={statuses} onChanged={onReferenceChanged} />
        )}
        {tab === "metadata" && (
          <DefinitionsSection
            definitions={definitions}
            onChanged={onReferenceChanged}
          />
        )}
        {tab === "actions" && (
          <BusinessActionsPanel onReferenceChanged={onReferenceChanged} />
        )}
        {tab === "travel" && (
          <TravelSection jobs={jobs} onChanged={onReferenceChanged} />
        )}
        {tab === "prim" && <PrimSection />}
        {tab === "access" && <AccessSection />}
      </div>
    </section>
  );
}

export function DestinationsSection({
  destinations,
  onChanged,
}: {
  destinations: Destination[];
  onChanged: () => void | Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="stack-form">
      <div>
        <button
          type="button"
          aria-expanded={editing === "new"}
          onClick={() => setEditing(editing === "new" ? null : "new")}
        >
          {editing === "new" ? "Annuler la création" : "Nouvelle destination"}
        </button>
      </div>
      {editing === "new" && (
        <DestinationForm
          key="new"
          onChanged={onChanged}
          onDone={() => setEditing(null)}
        />
      )}
      {destinations.length === 0 && (
        <p className="muted">Aucune destination enregistrée.</p>
      )}
      <div className="card-list settings-summary-list">
        {destinations.map((destination) => {
          const open = editing === destination.id;
          return (
            <div
              className="settings-summary-item"
              key={`${destination.id}-${destination.version}`}
            >
              <article className="card compact">
                <div className="section-header">
                  <div>
                    <h3>{destination.name}</h3>
                    <p>{destination.address_label}</p>
                    <p className="muted">
                      {destination.active ? "Active" : "Inactive"}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setEditing(open ? null : destination.id)}
                  >
                    {open ? "Fermer" : "Modifier"}
                  </button>
                </div>
                <details className="technical-details">
                  <summary>Informations techniques</summary>
                  <p>
                    Version {destination.version} · Identifiant {destination.id}
                    <br />
                    Coordonnées : {destination.latitude ??
                      "non renseignée"},{" "}
                    {destination.longitude ?? "non renseigné"}
                  </p>
                </details>
              </article>
              {open && (
                <DestinationForm
                  destination={destination}
                  onChanged={onChanged}
                  onDone={() => setEditing(null)}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DestinationForm({
  destination,
  onChanged,
  onDone,
}: {
  destination?: Destination;
  onChanged: () => void | Promise<void>;
  onDone?: () => void;
}) {
  const [form, setForm] = useState({
    name: destination?.name ?? "",
    address_label: destination?.address_label ?? "",
    latitude: destination?.latitude?.toString() ?? "",
    longitude: destination?.longitude?.toString() ?? "",
    active: destination?.active ?? true,
  });
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const geocode = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await api<{ results: GeocodeResult[] }>(
        `/api/geocode/search?q=${encodeURIComponent(form.address_label)}`,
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
      await api(
        destination
          ? `/api/destinations/${destination.id}`
          : "/api/destinations",
        {
          method: destination ? "PATCH" : "POST",
          body: {
            ...(destination ? { version: destination.version } : {}),
            name: form.name,
            address_label: form.address_label,
            latitude: form.latitude === "" ? null : Number(form.latitude),
            longitude: form.longitude === "" ? null : Number(form.longitude),
            active: form.active,
          },
        },
      );
      await onChanged();
      onDone?.();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="card stack-form">
      <h3>{destination?.name ?? "Nouvelle destination"}</h3>
      {destination && (
        <details className="technical-details">
          <summary>Informations techniques</summary>
          <p>
            Version {destination.version} · Identifiant {destination.id}
          </p>
        </details>
      )}
      <div className="form-grid">
        <label>
          Nom
          <input
            required
            maxLength={80}
            value={form.name}
            onChange={(event) =>
              setForm((state) => ({ ...state, name: event.target.value }))
            }
            placeholder="Collège de Paul"
          />
        </label>
        <label>
          Adresse
          <input
            required
            maxLength={500}
            value={form.address_label}
            onChange={(event) =>
              setForm((state) => ({
                ...state,
                address_label: event.target.value,
              }))
            }
          />
        </label>
        <label>
          Latitude
          <input
            type="number"
            step="any"
            min="-90"
            max="90"
            value={form.latitude}
            onChange={(event) =>
              setForm((state) => ({ ...state, latitude: event.target.value }))
            }
          />
        </label>
        <label>
          Longitude
          <input
            type="number"
            step="any"
            min="-180"
            max="180"
            value={form.longitude}
            onChange={(event) =>
              setForm((state) => ({ ...state, longitude: event.target.value }))
            }
          />
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={form.active}
            onChange={(event) =>
              setForm((state) => ({ ...state, active: event.target.checked }))
            }
          />{" "}
          Active
        </label>
      </div>
      <div className="button-row">
        {onDone && (
          <button type="button" onClick={onDone}>
            Annuler
          </button>
        )}
        <button
          type="button"
          disabled={busy || form.address_label.trim().length < 3}
          onClick={geocode}
        >
          Géocoder avec PRIM
        </button>
        <button type="submit" className="primary" disabled={busy}>
          {destination ? "Enregistrer" : "Créer"}
        </button>
      </div>
      {results.length > 1 && (
        <p className="warning">
          Plusieurs adresses sont possibles. Vérifiez le libellé, la commune, le
          type et le score avant de choisir ; aucune sélection automatique n’est
          faite.
        </p>
      )}
      {results.map((result) => (
        <button
          type="button"
          className="card compact text-left"
          key={result.id}
          onClick={() =>
            setForm((state) => ({
              ...state,
              address_label: result.label,
              latitude: result.latitude.toString(),
              longitude: result.longitude.toString(),
            }))
          }
        >
          {result.label} · {result.result_type ?? "type inconnu"} · score{" "}
          {result.confidence ?? "—"} · {result.latitude.toFixed(5)},{" "}
          {result.longitude.toFixed(5)}
        </button>
      ))}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export function StatusesSection({
  statuses,
  onChanged,
}: {
  statuses: Status[];
  onChanged: () => void | Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="stack-form">
      <div>
        <button
          type="button"
          aria-expanded={editing === "new"}
          onClick={() => setEditing(editing === "new" ? null : "new")}
        >
          {editing === "new" ? "Annuler la création" : "Nouveau statut"}
        </button>
      </div>
      {editing === "new" && (
        <StatusForm
          statuses={statuses}
          onChanged={onChanged}
          onDone={() => setEditing(null)}
        />
      )}
      {statuses.length === 0 && (
        <p className="muted">Aucun statut enregistré.</p>
      )}
      <div className="card-list settings-summary-list">
        {statuses.map((status) => {
          const open = editing === status.code;
          return (
            <div className="settings-summary-item" key={status.code}>
              <article className="card compact">
                <div className="section-header">
                  <div>
                    <StatusBadge label={status.label} color={status.color} />
                    <p className="muted">
                      {status.active ? "Active" : "Inactive"} ·{" "}
                      {status.is_candidate
                        ? "Candidat à l’achat"
                        : "Non candidat"}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setEditing(open ? null : status.code)}
                  >
                    {open ? "Fermer" : "Modifier"}
                  </button>
                </div>
                <details className="technical-details">
                  <summary>Informations techniques</summary>
                  <p>
                    Code {status.code} · Ordre {status.sort_order}
                  </p>
                </details>
              </article>
              {open && (
                <StatusForm
                  statuses={statuses}
                  status={status}
                  onChanged={onChanged}
                  onDone={() => setEditing(null)}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function StatusForm({
  status,
  statuses,
  onChanged,
  onDone,
}: {
  status?: Status;
  statuses: Status[];
  onChanged: () => void | Promise<void>;
  onDone?: () => void;
}) {
  const [form, setForm] = useState({
    code: status?.code ?? "",
    label: status?.label ?? "",
    color: status?.color ?? "#177245",
    sort_order: status?.sort_order.toString() ?? "10",
    is_candidate: status?.is_candidate ?? true,
    active: status?.active ?? true,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const normalizedColor = normalizeColor(form.color);
  const duplicates = statuses.filter(
    (item) =>
      item.active &&
      item.code !== status?.code &&
      normalizeColor(item.color) === normalizedColor,
  );
  const contrast = contrastRatio(form.color, "#ffffff");
  const accessibleColor = accessibleStatusColor(form.color);
  const insufficientContrast = contrast < ACCESSIBLE_TEXT_CONTRAST;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(status ? `/api/statuses/${status.code}` : "/api/statuses", {
        method: status ? "PATCH" : "POST",
        body: { ...form, sort_order: Number(form.sort_order) },
      });
      await onChanged();
      onDone?.();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="card stack-form">
      <h3>{status ? `Modifier ${status.label}` : "Nouveau statut"}</h3>
      <div className="form-grid">
        <label>
          Code
          <input
            required
            disabled={Boolean(status)}
            pattern="[a-z][a-z0-9_]*"
            value={form.code}
            onChange={(event) =>
              setForm((state) => ({ ...state, code: event.target.value }))
            }
          />
        </label>
        <label>
          Libellé
          <input
            required
            maxLength={80}
            value={form.label}
            onChange={(event) =>
              setForm((state) => ({ ...state, label: event.target.value }))
            }
          />
        </label>
        <label>
          Couleur
          <input
            type="color"
            value={form.color}
            onChange={(event) =>
              setForm((state) => ({ ...state, color: event.target.value }))
            }
          />
        </label>
        <label>
          Ordre
          <input
            type="number"
            min="0"
            value={form.sort_order}
            onChange={(event) =>
              setForm((state) => ({ ...state, sort_order: event.target.value }))
            }
          />
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={form.is_candidate}
            onChange={(event) =>
              setForm((state) => ({
                ...state,
                is_candidate: event.target.checked,
              }))
            }
          />{" "}
          Candidat à l’achat
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={form.active}
            onChange={(event) =>
              setForm((state) => ({ ...state, active: event.target.checked }))
            }
          />{" "}
          Actif pour les nouveaux biens
        </label>
      </div>
      <div className="status-preview" aria-live="polite">
        <strong>Aperçu accessible</strong>
        <StatusBadge
          label={form.label || "Libellé du statut"}
          color={form.color}
        />
        <span style={{ color: accessibleColor }}>
          Titre du bien avec ce statut
        </span>
      </div>
      {duplicates.length > 0 && (
        <p className="warning" role="status">
          Couleur dupliquée avec :{" "}
          {duplicates.map((item) => item.label).join(", ")}. Choisissez une
          teinte distincte pour les statuts actifs.
        </p>
      )}
      {insufficientContrast && (
        <div className="warning" role="status">
          <p>
            Contraste du titre : {contrast.toFixed(2)}:1, insuffisant sur fond
            blanc. Minimum recommandé : {ACCESSIBLE_TEXT_CONTRAST}:1.
          </p>
          <button
            type="button"
            onClick={() =>
              setForm((state) => ({ ...state, color: accessibleColor }))
            }
          >
            Utiliser la variante accessible {accessibleColor}
          </button>
        </div>
      )}
      <div className="button-row">
        {onDone && (
          <button type="button" onClick={onDone}>
            Annuler
          </button>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {status ? "Enregistrer le statut" : "Créer le statut"}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export function DefinitionsSection({
  definitions,
  onChanged,
}: {
  definitions: MetadataDefinition[];
  onChanged: () => void | Promise<void>;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <div className="stack-form">
      <div>
        <button
          type="button"
          aria-expanded={editing === "new"}
          onClick={() => setEditing(editing === "new" ? null : "new")}
        >
          {editing === "new" ? "Annuler la création" : "Nouvelle métadonnée"}
        </button>
      </div>
      {editing === "new" && (
        <DefinitionForm onChanged={onChanged} onDone={() => setEditing(null)} />
      )}
      {definitions.length === 0 && (
        <p className="muted">Aucune métadonnée enregistrée.</p>
      )}
      <div className="card-list settings-summary-list">
        {definitions.map((definition) => {
          const open = editing === definition.key;
          return (
            <div
              className="settings-summary-item"
              key={`${definition.key}-${definition.updated_at}`}
            >
              <article className="card compact">
                <div className="section-header">
                  <div>
                    <h3>{metadataLabel(definition.key)}</h3>
                    <p className="muted">
                      {metadataTypeLabels[definition.value_type]}
                      {definition.unit ? ` · ${definition.unit}` : ""} ·{" "}
                      {metadataStateLabels[definition.state]} ·{" "}
                      {definition.filterable ? "Filtrable" : "Non filtrable"}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setEditing(open ? null : definition.key)}
                  >
                    {open ? "Fermer" : "Modifier"}
                  </button>
                </div>
                <details className="technical-details">
                  <summary>Informations techniques</summary>
                  <p>
                    Clé {definition.key} · Mise à jour le{" "}
                    {new Date(definition.updated_at).toLocaleString("fr-FR")}
                    {definition.enum_values
                      ? ` · Valeurs : ${definition.enum_values.join(", ")}`
                      : ""}
                  </p>
                </details>
              </article>
              {open && (
                <DefinitionForm
                  definition={definition}
                  onChanged={onChanged}
                  onDone={() => setEditing(null)}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function DefinitionForm({
  definition,
  onChanged,
  onDone,
}: {
  definition?: MetadataDefinition;
  onChanged: () => void | Promise<void>;
  onDone?: () => void;
}) {
  const [form, setForm] = useState({
    key: definition?.key ?? "",
    value_type: definition?.value_type ?? ("text" as MetadataType),
    unit: definition?.unit ?? "",
    filterable: definition?.filterable ?? false,
    state: definition?.state ?? ("active" as MetadataDefinition["state"]),
    enum_values: definition?.enum_values?.join(", ") ?? "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api(
        definition
          ? `/api/metadata-definitions/${encodeURIComponent(definition.key)}`
          : "/api/metadata-definitions",
        {
          method: definition ? "PATCH" : "POST",
          body: {
            key: form.key,
            value_type: form.value_type,
            unit: form.unit || null,
            filterable: form.filterable,
            state: form.state,
            enum_values:
              form.value_type === "enum"
                ? form.enum_values
                    .split(",")
                    .map((value) => value.trim())
                    .filter(Boolean)
                : null,
          },
        },
      );
      await onChanged();
      onDone?.();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="card stack-form">
      <h3>
        {definition
          ? `Modifier ${metadataLabel(definition.key)}`
          : "Nouvelle métadonnée"}
      </h3>
      <div className="form-grid">
        <label>
          Clé
          <input
            required
            disabled={Boolean(definition)}
            pattern="[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*"
            value={form.key}
            onChange={(event) =>
              setForm((state) => ({ ...state, key: event.target.value }))
            }
            placeholder="domaine.champ"
          />
        </label>
        <label>
          Type
          <select
            value={form.value_type}
            onChange={(event) =>
              setForm((state) => ({
                ...state,
                value_type: event.target.value as MetadataType,
              }))
            }
          >
            <option value="text">Texte</option>
            <option value="number">Nombre</option>
            <option value="boolean">Booléen</option>
            <option value="date">Date</option>
            <option value="enum">Énumération</option>
          </select>
        </label>
        <label>
          Unité
          <input
            maxLength={40}
            value={form.unit}
            onChange={(event) =>
              setForm((state) => ({ ...state, unit: event.target.value }))
            }
          />
        </label>
        <label>
          État
          <select
            value={form.state}
            onChange={(event) =>
              setForm((state) => ({
                ...state,
                state: event.target.value as MetadataDefinition["state"],
              }))
            }
          >
            <option value="proposed">Proposée</option>
            <option value="active">Active</option>
            <option value="rejected">Rejetée</option>
          </select>
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={form.filterable}
            onChange={(event) =>
              setForm((state) => ({
                ...state,
                filterable: event.target.checked,
              }))
            }
          />{" "}
          Filtrable exactement
        </label>
        {form.value_type === "enum" && (
          <label className="full-field">
            Valeurs séparées par des virgules
            <input
              required
              value={form.enum_values}
              onChange={(event) =>
                setForm((state) => ({
                  ...state,
                  enum_values: event.target.value,
                }))
              }
            />
          </label>
        )}
      </div>
      <div className="button-row">
        {onDone && (
          <button type="button" onClick={onDone}>
            Annuler
          </button>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {definition
            ? "Enregistrer / valider / rejeter"
            : "Créer la définition"}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export function TravelSection({
  jobs,
  onChanged,
}: {
  jobs: TravelJob[];
  onChanged: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const recompute = async () => {
    setBusy(true);
    setError("");
    try {
      await api("/api/travel-times/recompute", {
        method: "POST",
        body: { context_key: DEFAULT_TRAVEL_CONTEXT },
      });
      await onChanged();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="stack-form">
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={recompute}
      >
        Recalculer au prochain jour ouvré à 08:00
      </button>
      <p className="muted">
        Le calcul utilise le prochain lundi au vendredi à 08:00, heure de Paris,
        hors jours fériés français. Il ne démarre qu’après ce clic et consomme
        le quota PRIM. Marche et transport sont tentés séparément en horaires de
        base ; la marche seule reste désactivée tant que ses paramètres ne sont
        pas validés.
      </p>
      <div className="card-list">
        {jobs.map((job) => (
          <article key={job.id} className="card compact">
            <strong>{travelJobStatusLabels[job.status]}</strong>
            <p>
              Tentatives : {job.attempts} · {job.last_error ?? "Aucune erreur"}
              <br />
              {new Date(job.updated_at).toLocaleString("fr-FR")}
            </p>
            <details className="technical-details">
              <summary>Informations techniques</summary>
              <p>
                Localisation {job.location_id} · destination{" "}
                {job.destination_id} · version {job.destination_version}
                <br />
                Départ demandé :{" "}
                {job.requested_at
                  ? new Date(job.requested_at).toLocaleString("fr-FR")
                  : "non daté"}
                <br />
                Contexte {job.context_key} · fournisseur {job.provider_key}
              </p>
            </details>
          </article>
        ))}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function PrimSection() {
  const [configured, setConfigured] = useState(false);
  const [walkVerified, setWalkVerified] = useState(false);
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const result = await api<{ configured: boolean; walkVerified: boolean }>(
        "/api/integrations/prim",
      );
      setConfigured(result.configured);
      setWalkVerified(result.walkVerified);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/api/integrations/prim", {
        method: "POST",
        body: { apiKey },
      });
      setApiKey("");
      setConfigured(true);
      setNotice(
        "Clé PRIM chiffrée et enregistrée. Elle ne sera plus affichée.",
      );
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-form">
      <p className="muted">
        État : {configured ? "clé configurée" : "aucune clé configurée"}. La clé
        est chiffrée dans le coffre de l’application et jamais renvoyée par
        l’API. La saisir à nouveau permet de la remplacer.
      </p>
      {!walkVerified && (
        <p className="warning">
          Les temps de marche PRIM restent désactivés tant que leurs paramètres
          n’ont pas été validés avec de vraies réponses PRIM.
        </p>
      )}
      <form onSubmit={submit} className="stack-form">
        <label>
          {configured ? "Remplacer la clé API PRIM" : "Clé API PRIM"}
          <input
            type="password"
            required
            maxLength={500}
            autoComplete="off"
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
          />
        </label>
        <button
          type="submit"
          className="primary"
          disabled={busy || !apiKey.trim()}
        >
          Chiffrer et enregistrer
        </button>
      </form>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function AccessSection() {
  const [keys, setKeys] = useState<AgentKeyMetadata[]>([]);
  const [label, setLabel] = useState("");
  const [oneTimeSecret, setOneTimeSecret] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await api<{ keys: AgentKeyMetadata[] }>("/api/agent-keys");
      setKeys(result.keys);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await api<{ secret: string; key: AgentKeyMetadata }>(
        "/api/agent-keys",
        { method: "POST", body: { label } },
      );
      setOneTimeSecret(result.secret);
      setLabel("");
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (keyLabel: string) => {
    setBusy(true);
    setError("");
    try {
      await api("/api/agent-keys/revoke", {
        method: "POST",
        body: { label: keyLabel },
      });
      await load();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack-form">
      <p className="warning">
        Rotation manuelle requise. Deux secrets actifs maximum. Copiez le secret
        dans le connecteur Vibe maintenant : seul son hash SHA-256 est stocké.
      </p>
      <form onSubmit={create} className="button-row">
        <label className="grow">
          Libellé du nouveau secret
          <input
            required
            maxLength={80}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          Générer une fois
        </button>
      </form>
      {oneTimeSecret && (
        <label>
          Secret affiché une seule fois
          <textarea
            readOnly
            rows={3}
            value={oneTimeSecret}
            onFocus={(event) => event.target.select()}
          />
        </label>
      )}
      <div className="card-list">
        {keys.map((key) => (
          <article
            key={`${key.label}-${key.created_at}`}
            className="card compact"
          >
            <strong>{key.label}</strong>
            <p>
              Créé : {new Date(key.created_at).toLocaleString("fr-FR")}
              <br />
              Dernière utilisation :{" "}
              {key.last_used_at
                ? new Date(key.last_used_at).toLocaleString("fr-FR")
                : "jamais"}
              <br />
              Révoqué :{" "}
              {key.revoked_at
                ? new Date(key.revoked_at).toLocaleString("fr-FR")
                : "non"}
            </p>
            {!key.revoked_at && (
              <button
                type="button"
                disabled={busy}
                onClick={() => revoke(key.label)}
              >
                Révoquer
              </button>
            )}
          </article>
        ))}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
