import { useId, useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage } from "../api";
import { metadataTypeLabels } from "../shared/labels";
import type {
  MetadataDefinition,
  MetadataValue,
  PropertyComment,
  PropertyDetail,
  PropertyMetadata,
  Status,
} from "../shared/types";
import { ComparablesPanel } from "./ComparablesPanel";
import { ListingPanel } from "./ListingPanel";
import { LocationPanel } from "./LocationPanel";
import { MergePanel } from "./MergePanel";
import { Modal } from "./Modal";
import { PropertyCoreForm } from "./PropertyCoreForm";
import { PropertyPhotosPanel } from "./PropertyPhotosPanel";
import { PropertySummary } from "./PropertySummary";
import { StatusBadge } from "./StatusBadge";
import { Tabs, tabId, tabPanelId } from "./Tabs";
import type { TabItem } from "./Tabs";

interface PropertyEditorProps {
  property: PropertyDetail;
  statuses: Status[];
  definitions: MetadataDefinition[];
  onChanged: (property: PropertyDetail) => void | Promise<void>;
  onClose: () => void;
  returnToMap?: boolean;
  onRestoreFocus?: () => void;
}

type Tab =
  | "summary"
  | "general"
  | "listings"
  | "photos"
  | "location"
  | "comparables"
  | "merges";

export function PropertyEditor({
  property,
  statuses,
  definitions,
  onChanged,
  onClose,
  returnToMap = false,
  onRestoreFocus,
}: PropertyEditorProps) {
  const [tab, setTab] = useState<Tab>("summary");
  const closeLabel = returnToMap ? "Retour à la carte" : "Fermer";
  const tabsId = useId();
  const items: Array<TabItem<Tab>> = [
    { id: "summary", label: "Synthèse" },
    { id: "general", label: "Détails techniques" },
    { id: "listings", label: `Annonces (${property.urls.length})` },
    { id: "photos", label: `Photos (${property.photos.length})` },
    { id: "location", label: `Localisation (${property.locations.length})` },
    { id: "comparables", label: "Comparables" },
    { id: "merges", label: `Doublons (${property.merge_proposals.length})` },
  ];
  return (
    <Modal
      labelledBy="property-editor-title"
      onClose={onClose}
      className="property-editor"
      restoreFocus={onRestoreFocus}
    >
      <header
        className={`modal-header${returnToMap ? " map-editor-header" : ""}`}
      >
        <div>
          <h2 id="property-editor-title">{property.address_label}</h2>
          <StatusBadge
            label={property.status_label}
            color={property.status_color}
          />
          <details className="technical-details">
            <summary>Informations techniques</summary>
            <p>
              Bien n° {property.numeric_id} · Version {property.version} ·
              Identifiant stable {property.id}
            </p>
          </details>
        </div>
        <button
          type="button"
          className={returnToMap ? "editor-back-button" : "icon-button"}
          onClick={onClose}
          aria-label={closeLabel}
        >
          {returnToMap ? "← Retour à la carte" : "×"}
        </button>
      </header>
      <Tabs
        idPrefix={tabsId}
        label="Sections de la fiche"
        items={items}
        value={tab}
        onChange={setTab}
      />
      <div
        className="modal-body"
        role="tabpanel"
        id={tabPanelId(tabsId)}
        aria-labelledby={tabId(tabsId, tab)}
        tabIndex={0}
      >
        {tab === "summary" && (
          <PropertySummary
            key={`summary-${property.id}-${property.version}`}
            property={property}
            statuses={statuses}
            onChanged={onChanged}
          />
        )}
        {tab === "general" && (
          <div className="stack-form">
            <PropertyCoreForm
              key={`core-${property.version}`}
              property={property}
              statuses={statuses}
              onSaved={onChanged}
            />
            <MetadataSection
              key={`metadata-${property.version}`}
              property={property}
              definitions={definitions}
              onChanged={onChanged}
            />
            <CommentsSection
              key={`comments-${property.version}`}
              property={property}
              onChanged={onChanged}
            />
          </div>
        )}
        {tab === "listings" && (
          <ListingPanel
            key={`listings-${property.version}`}
            property={property}
            onChanged={onChanged}
          />
        )}
        {tab === "photos" && (
          <PropertyPhotosPanel
            key={`photos-${property.id}-${property.version}`}
            property={property}
            onChanged={onChanged}
          />
        )}
        {tab === "location" && (
          <LocationPanel
            key={`location-${property.version}`}
            property={property}
            onChanged={onChanged}
          />
        )}
        {tab === "comparables" && (
          <ComparablesPanel
            key={`comparables-${property.id}-${property.version}`}
            property={property}
          />
        )}
        {tab === "merges" && (
          <MergePanel
            key={`merges-${property.version}`}
            property={property}
            onChanged={onChanged}
          />
        )}
      </div>
    </Modal>
  );
}

function MetadataSection({
  property,
  definitions,
  onChanged,
}: {
  property: PropertyDetail;
  definitions: MetadataDefinition[];
  onChanged: (property: PropertyDetail) => void | Promise<void>;
}) {
  const active = definitions.filter(
    (definition) => definition.state === "active",
  );
  return (
    <section>
      <h3>Métadonnées typées</h3>
      <p className="muted">
        Cave et type de salle de bains inclus. Les propositions restent
        inactives jusqu’à validation dans les paramètres.
      </p>
      <div className="card-list">
        {active.map((definition) => (
          <MetadataValueRow
            key={`${definition.key}-${property.version}`}
            property={property}
            definition={definition}
            existing={property.metadata.find(
              (item) => item.definition_key === definition.key,
            )}
            onChanged={onChanged}
          />
        ))}
      </div>
    </section>
  );
}

function MetadataValueRow({
  property,
  definition,
  existing,
  onChanged,
}: {
  property: PropertyDetail;
  definition: MetadataDefinition;
  existing: PropertyMetadata | undefined;
  onChanged: (property: PropertyDetail) => void | Promise<void>;
}) {
  const [value, setValue] = useState(() =>
    existing?.value === undefined
      ? definition.value_type === "boolean"
        ? "false"
        : ""
      : String(existing.value),
  );
  const [source, setSource] = useState(existing?.source ?? "user");
  const [confidence, setConfidence] = useState(
    existing?.confidence?.toString() ?? "",
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    setError("");
    let parsed: MetadataValue;
    if (definition.value_type === "boolean") parsed = value === "true";
    else if (definition.value_type === "number") parsed = Number(value);
    else parsed = value;
    try {
      const result = await api<{ property: PropertyDetail }>(
        `/api/properties/${property.id}/metadata`,
        {
          method: "POST",
          body: {
            definition_key: definition.key,
            value: parsed,
            source,
            confidence: confidence === "" ? null : Number(confidence),
            version: property.version,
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
    <article className="card compact">
      <strong>{definition.key}</strong>{" "}
      <span className="muted">
        ({metadataTypeLabels[definition.value_type]}
        {definition.unit ? ` · ${definition.unit}` : ""})
      </span>
      <div className="form-grid three">
        <label>
          Valeur
          {definition.value_type === "boolean" ? (
            <select
              value={value}
              onChange={(event) => setValue(event.target.value)}
            >
              <option value="false">Non</option>
              <option value="true">Oui</option>
            </select>
          ) : definition.value_type === "enum" ? (
            <select
              value={value}
              onChange={(event) => setValue(event.target.value)}
            >
              <option value="" disabled>
                Choisir une valeur
              </option>
              {definition.enum_values?.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          ) : (
            <input
              type={
                definition.value_type === "number"
                  ? "number"
                  : definition.value_type === "date"
                    ? "date"
                    : "text"
              }
              step="any"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          )}
        </label>
        <label>
          Source
          <input
            required
            maxLength={80}
            value={source}
            onChange={(event) => setSource(event.target.value)}
          />
        </label>
        <label>
          Confiance (0–1)
          <input
            type="number"
            min="0"
            max="1"
            step="0.01"
            value={confidence}
            onChange={(event) => setConfidence(event.target.value)}
          />
        </label>
      </div>
      <button
        type="button"
        disabled={
          busy ||
          (definition.value_type !== "boolean" &&
            definition.value_type !== "text" &&
            value === "")
        }
        onClick={save}
      >
        Enregistrer {definition.key}
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}

function CommentsSection({
  property,
  onChanged,
}: {
  property: PropertyDetail;
  onChanged: (property: PropertyDetail) => void | Promise<void>;
}) {
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<PropertyComment | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = editing
        ? await api<{ property: PropertyDetail }>(
            `/api/properties/${property.id}/comments/${editing.id}`,
            { method: "PATCH", body: { body, version: property.version } },
          )
        : await api<{ property: PropertyDetail }>(
            `/api/properties/${property.id}/comments`,
            { method: "POST", body: { body, version: property.version } },
          );
      setBody("");
      setEditing(null);
      await onChanged(result.property);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h3>Commentaires historiques</h3>
      <form onSubmit={submit} className="stack-form">
        <label>
          {editing ? "Modifier le commentaire" : "Nouveau commentaire"}
          <textarea
            required
            rows={3}
            maxLength={10_000}
            value={body}
            onChange={(event) => setBody(event.target.value)}
          />
        </label>
        <div className="button-row">
          <button type="submit" className="primary" disabled={busy}>
            {editing ? "Enregistrer la modification" : "Ajouter"}
          </button>
          {editing && (
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setBody("");
              }}
            >
              Annuler la modification
            </button>
          )}
        </div>
      </form>
      <div className="card-list">
        {property.comments.map((comment) => (
          <article key={comment.id} className="card compact">
            <p>{comment.body}</p>
            <small>
              {comment.origin} ·{" "}
              {new Date(comment.created_at).toLocaleString("fr-FR")}
            </small>
            <button
              type="button"
              onClick={() => {
                setEditing(comment);
                setBody(comment.body);
              }}
            >
              Modifier
            </button>
          </article>
        ))}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
