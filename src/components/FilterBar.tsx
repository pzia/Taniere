import { useEffect, useId, useRef, useState } from "react";
import type { Dispatch, FormEvent, SetStateAction } from "react";
import {
  appliedFilterChips,
  clonePropertyFilters,
  defaultPropertyFilters,
  removeFilterChip,
  sortFilterLabels,
} from "../shared/filter-chips";
import type { NumericFilterKey } from "../shared/filter-chips";
import { metadataLabel } from "../shared/labels";
import { DEFAULT_TRAVEL_CONTEXT } from "../shared/travel-context";
import type {
  Destination,
  MetadataDefinition,
  PropertyFilters,
  SavedFilter,
  Status,
} from "../shared/types";
import { Modal } from "./Modal";

interface FilterBarProps {
  filters: PropertyFilters;
  destinations: Destination[];
  statuses: Status[];
  definitions: MetadataDefinition[];
  savedFilters: SavedFilter[];
  hidden?: boolean;
  mobile?: boolean;
  onApply: (filters: PropertyFilters) => void;
  onSave: (name: string, filters: PropertyFilters) => void | Promise<void>;
}

type DraftSetter = Dispatch<SetStateAction<PropertyFilters>>;

export function FilterBar({
  filters,
  destinations,
  statuses,
  definitions,
  savedFilters,
  hidden = false,
  mobile = false,
  onApply,
  onSave,
}: FilterBarProps) {
  const [draft, setDraft] = useState<PropertyFilters>(() =>
    clonePropertyFilters(filters),
  );
  const [open, setOpen] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [filterName, setFilterName] = useState("");
  const [busy, setBusy] = useState(false);
  const openRef = useRef(open);
  const suspendedOpen = useRef(false);
  const titleId = useId();
  openRef.current = open;
  const chips = appliedFilterChips(
    filters,
    destinations,
    statuses,
    definitions,
  );

  useEffect(() => {
    setDraft(clonePropertyFilters(filters));
  }, [filters]);

  useEffect(() => {
    if (hidden) {
      suspendedOpen.current = openRef.current;
      setOpen(false);
    } else if (suspendedOpen.current) {
      suspendedOpen.current = false;
      setOpen(true);
    }
  }, [hidden]);

  const apply = (next: PropertyFilters) => {
    onApply(next);
    if (mobile) setOpen(false);
  };
  const applyDraft = () =>
    apply(prepareFilters(draft, destinations, definitions));
  const cancel = () => {
    setDraft(clonePropertyFilters(filters));
    if (mobile) setOpen(false);
  };
  const reset = () => apply(defaultPropertyFilters());
  const save = async () => {
    if (!filterName.trim()) return;
    setBusy(true);
    try {
      await onSave(filterName.trim(), clonePropertyFilters(filters));
      setFilterName("");
    } finally {
      setBusy(false);
    }
  };
  const summary = (
    <>
      <span>Filtres et recherche</span>
      <span className="filter-summary-status">
        {chips.length > 0
          ? `Filtres actifs · ${chips.length}`
          : "Aucun filtre actif"}
      </span>
    </>
  );
  const editor = (
    <FilterEditor
      draft={draft}
      setDraft={setDraft}
      applied={filters}
      destinations={destinations}
      statuses={statuses}
      definitions={definitions}
      savedFilters={savedFilters}
      advancedOpen={advancedOpen}
      setAdvancedOpen={setAdvancedOpen}
      filterName={filterName}
      setFilterName={setFilterName}
      busy={busy}
      mobile={mobile}
      onApply={applyDraft}
      onCancel={cancel}
      onReset={reset}
      onLoad={(next) => apply(next)}
      onSave={() => void save()}
    />
  );

  return (
    <div className="filter-area" hidden={hidden}>
      <AppliedFilters
        chips={chips}
        onRemove={(id) => onApply(removeFilterChip(filters, id))}
        onReset={() => onApply(defaultPropertyFilters())}
      />
      {mobile ? (
        <>
          <button
            type="button"
            className="filter-mobile-trigger"
            aria-expanded={open}
            aria-controls={`${titleId}-panel`}
            onClick={() => setOpen(true)}
          >
            {summary}
          </button>
          {open && (
            <Modal
              labelledBy={titleId}
              onClose={cancel}
              className="filter-sheet"
            >
              <header className="modal-header">
                <h2 id={titleId}>Filtres et recherche</h2>
                <button
                  type="button"
                  className="icon-button"
                  onClick={cancel}
                  aria-label="Fermer et annuler les modifications"
                >
                  ×
                </button>
              </header>
              <div className="modal-body" id={`${titleId}-panel`}>
                {editor}
              </div>
            </Modal>
          )}
        </>
      ) : (
        <details
          className="filter-bar"
          open={open}
          onToggle={(event) => setOpen(event.currentTarget.open)}
        >
          <summary tabIndex={0}>{summary}</summary>
          {editor}
        </details>
      )}
    </div>
  );
}

function AppliedFilters({
  chips,
  onRemove,
  onReset,
}: {
  chips: Array<{ id: string; label: string }>;
  onRemove: (id: string) => void;
  onReset: () => void;
}) {
  if (chips.length === 0) return null;
  return (
    <section className="applied-filters" aria-label="Filtres appliqués">
      <strong>Filtres appliqués :</strong>
      <ul>
        {chips.map((chip) => (
          <li key={chip.id}>
            <button
              type="button"
              className="filter-chip"
              onClick={(event) => {
                const button = event.currentTarget;
                const area = button.closest(".filter-area");
                const item = button.closest("li");
                const target =
                  item?.nextElementSibling?.querySelector<HTMLElement>(
                    "button",
                  ) ??
                  item?.previousElementSibling?.querySelector<HTMLElement>(
                    "button",
                  );
                const fallback = button
                  .closest("section")
                  ?.querySelector<HTMLElement>(":scope > button");
                onRemove(chip.id);
                requestAnimationFrame(() => {
                  if (target?.isConnected) target.focus();
                  else if (fallback?.isConnected) fallback.focus();
                  else
                    area
                      ?.querySelector<HTMLElement>(
                        ".filter-bar > summary, .filter-mobile-trigger",
                      )
                      ?.focus();
                });
              }}
              aria-label={`Retirer le filtre ${chip.label}`}
            >
              {chip.label} <span aria-hidden="true">×</span>
            </button>
          </li>
        ))}
      </ul>
      <button
        type="button"
        onClick={(event) => {
          const area = event.currentTarget.closest(".filter-area");
          onReset();
          requestAnimationFrame(() =>
            area
              ?.querySelector<HTMLElement>(
                ".filter-bar > summary, .filter-mobile-trigger",
              )
              ?.focus(),
          );
        }}
      >
        Tout réinitialiser
      </button>
    </section>
  );
}

export function FilterEditor({
  draft,
  setDraft,
  applied,
  destinations,
  statuses,
  definitions,
  savedFilters,
  advancedOpen,
  setAdvancedOpen,
  filterName,
  setFilterName,
  busy,
  mobile,
  onApply,
  onCancel,
  onReset,
  onLoad,
  onSave,
}: {
  draft: PropertyFilters;
  setDraft: DraftSetter;
  applied: PropertyFilters;
  destinations: Destination[];
  statuses: Status[];
  definitions: MetadataDefinition[];
  savedFilters: SavedFilter[];
  advancedOpen: boolean;
  setAdvancedOpen: (open: boolean) => void;
  filterName: string;
  setFilterName: (name: string) => void;
  busy: boolean;
  mobile: boolean;
  onApply: () => void;
  onCancel: () => void;
  onReset: () => void;
  onLoad: (filters: PropertyFilters) => void;
  onSave: () => void;
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onApply();
  };
  const activeDefinitions = definitions.filter(
    (definition) => definition.state === "active" && definition.filterable,
  );
  return (
    <div className="stack-form">
      <form onSubmit={submit} className="stack-form">
        <div className="form-grid filter-grid">
          <FilterInput
            label="Prix min (€)"
            field="min_price_eur"
            draft={draft}
            setDraft={setDraft}
          />
          <FilterInput
            label="Prix max (€)"
            field="max_price_eur"
            draft={draft}
            setDraft={setDraft}
          />
          <FilterInput
            label="Surface min (m²)"
            field="min_surface_m2"
            draft={draft}
            setDraft={setDraft}
            step="0.01"
          />
          <FilterInput
            label="Surface max (m²)"
            field="max_surface_m2"
            draft={draft}
            setDraft={setDraft}
            step="0.01"
          />
          <FilterInput
            label="Chambres min"
            field="min_bedrooms"
            draft={draft}
            setDraft={setDraft}
          />
          <FilterInput
            label="Chambres max"
            field="max_bedrooms"
            draft={draft}
            setDraft={setDraft}
          />
          <label>
            Statut des chambres
            <select
              value={draft.bedrooms_status ?? ""}
              onChange={(event) =>
                setDraft((current) => {
                  const next = clonePropertyFilters(current);
                  if (event.target.value)
                    next.bedrooms_status = event.target
                      .value as PropertyFilters["bedrooms_status"];
                  else delete next.bedrooms_status;
                  return next;
                })
              }
            >
              <option value="">Tous</option>
              <option value="confirmed">Confirmé</option>
              <option value="approximate">Approximatif</option>
              <option value="disputed">Contesté</option>
              <option value="unknown">Inconnu</option>
            </select>
          </label>
          <label>
            Statut du bien
            <select
              value={draft.status_code ?? ""}
              onChange={(event) =>
                setDraft((current) => {
                  const next = clonePropertyFilters(current);
                  if (event.target.value) next.status_code = event.target.value;
                  else delete next.status_code;
                  return next;
                })
              }
            >
              <option value="">Tous</option>
              {statuses.map((status) => (
                <option key={status.code} value={status.code}>
                  {status.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <DestinationFilters
          draft={draft}
          setDraft={setDraft}
          destinations={destinations}
        />

        <div className="form-grid filter-grid">
          <label>
            Tri
            <select
              value={draft.sort ?? "updated_desc"}
              onChange={(event) =>
                setDraft((current) => ({
                  ...clonePropertyFilters(current),
                  sort: event.target.value as PropertyFilters["sort"],
                }))
              }
            >
              {Object.entries(sortFilterLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={!draft.candidates_only}
              onChange={(event) =>
                setDraft((current) => ({
                  ...clonePropertyFilters(current),
                  candidates_only: !event.target.checked,
                }))
              }
            />{" "}
            Inclure les non-candidats (refusés, archivés et fusionnés)
          </label>
        </div>

        <details
          className="advanced-filters"
          open={advancedOpen}
          onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
        >
          <summary>Filtres avancés</summary>
          <div className="form-grid filter-grid">
            <FilterInput
              label="Chambres de service min"
              field="min_service_rooms"
              draft={draft}
              setDraft={setDraft}
            />
            <FilterInput
              label="Chambres de service max"
              field="max_service_rooms"
              draft={draft}
              setDraft={setDraft}
            />
            <FilterInput
              label="Pièces convertibles min"
              field="min_convertible_rooms"
              draft={draft}
              setDraft={setDraft}
            />
            <FilterInput
              label="Pièces convertibles max"
              field="max_convertible_rooms"
              draft={draft}
              setDraft={setDraft}
            />
            <FilterInput
              label="Salon min (m²)"
              field="min_living_room_m2"
              draft={draft}
              setDraft={setDraft}
              step="0.01"
              help="Minimum inclus : saisissez 25,01 pour exclure exactement 25 m²."
            />
            <FilterInput
              label="Salon max (m²)"
              field="max_living_room_m2"
              draft={draft}
              setDraft={setDraft}
              step="0.01"
            />
            <FilterInput
              label="Hauteur min (m)"
              field="min_ceiling_height_m"
              draft={draft}
              setDraft={setDraft}
              step="0.01"
            />
            <FilterInput
              label="Hauteur max (m)"
              field="max_ceiling_height_m"
              draft={draft}
              setDraft={setDraft}
              step="0.01"
            />
            <FilterInput
              label="Année min"
              field="building_year_min"
              draft={draft}
              setDraft={setDraft}
            />
            <FilterInput
              label="Année max"
              field="building_year_max"
              draft={draft}
              setDraft={setDraft}
            />
            <FilterInput
              label="Âge min"
              field="building_age_min"
              draft={draft}
              setDraft={setDraft}
            />
            <FilterInput
              label="Âge max"
              field="building_age_max"
              draft={draft}
              setDraft={setDraft}
            />
          </div>
          {activeDefinitions.length > 0 && (
            <fieldset>
              <legend>Métadonnées exactes</legend>
              <div className="form-grid">
                {activeDefinitions.map((definition) => (
                  <MetadataInput
                    key={definition.key}
                    definition={definition}
                    draft={draft}
                    setDraft={setDraft}
                  />
                ))}
              </div>
            </fieldset>
          )}
        </details>

        <div className={`button-row${mobile ? " form-actions" : ""}`}>
          <button type="button" onClick={onCancel}>
            Annuler
          </button>
          <button type="button" onClick={onReset}>
            Réinitialiser
          </button>
          <button type="submit" className="primary">
            Appliquer aux liste, carte et export
          </button>
        </div>
      </form>

      <div className="saved-filters">
        <label>
          Charger un filtre enregistré
          <select
            value=""
            onChange={(event) => {
              const saved = savedFilters.find(
                (candidate) => candidate.id === event.target.value,
              );
              if (saved)
                onLoad({
                  ...saved.criteria,
                  ...(saved.criteria.metadata
                    ? { metadata: { ...saved.criteria.metadata } }
                    : {}),
                  candidates_only: saved.candidates_only,
                  destination_limits: saved.destination_limits.map((limit) => ({
                    ...limit,
                  })),
                  travel_context:
                    !saved.criteria.travel_context ||
                    saved.criteria.travel_context === "default"
                      ? DEFAULT_TRAVEL_CONTEXT
                      : saved.criteria.travel_context,
                  sort: saved.criteria.sort ?? "updated_desc",
                });
            }}
          >
            <option value="" disabled>
              Charger…
            </option>
            {savedFilters.map((filter) => (
              <option key={filter.id} value={filter.id}>
                {filter.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Nom du filtre appliqué
          <input
            value={filterName}
            maxLength={80}
            onChange={(event) => setFilterName(event.target.value)}
            placeholder="Mes critères"
          />
        </label>
        <button
          type="button"
          disabled={busy || !filterName.trim()}
          onClick={onSave}
        >
          Enregistrer le filtre appliqué
        </button>
        <small>
          L’enregistrement utilise les critères appliqués (
          {
            appliedFilterChips(applied, destinations, statuses, definitions)
              .length
          }
          ), pas le brouillon en cours.
        </small>
      </div>
    </div>
  );
}

function DestinationFilters({
  draft,
  setDraft,
  destinations,
}: {
  draft: PropertyFilters;
  setDraft: DraftSetter;
  destinations: Destination[];
}) {
  const update = (id: string, included: boolean, minutes?: string) => {
    setDraft((current) => {
      const next = clonePropertyFilters(current);
      const existing = next.destination_limits.find(
        (limit) => limit.destination_id === id,
      );
      const others = next.destination_limits.filter(
        (limit) => limit.destination_id !== id,
      );
      const maxSeconds =
        minutes === undefined
          ? (existing?.max_seconds ?? 1800)
          : minutes === ""
            ? 0
            : Number(minutes) * 60;
      next.destination_limits = included
        ? [...others, { destination_id: id, max_seconds: maxSeconds }]
        : others;
      return next;
    });
  };
  const active = destinations.filter((destination) => destination.active);
  const includedCount = draft.destination_limits.filter((limit) =>
    active.some((destination) => destination.id === limit.destination_id),
  ).length;
  return (
    <fieldset>
      <legend>Destinations — chaque seuil est strict et indépendant</legend>
      <div className="form-grid">
        {active.map((destination) => {
          const limit = draft.destination_limits.find(
            (candidate) => candidate.destination_id === destination.id,
          );
          const included = Boolean(limit);
          return (
            <div key={destination.id} className="destination-filter">
              <label className="checkbox">
                <input
                  type="checkbox"
                  checked={included}
                  onChange={(event) =>
                    update(destination.id, event.target.checked)
                  }
                />{" "}
                {destination.name}
              </label>
              <label>
                Seuil (minutes)
                <input
                  type="number"
                  min="1"
                  max="1440"
                  step="1"
                  disabled={!included}
                  required={included}
                  value={
                    limit && limit.max_seconds > 0 ? limit.max_seconds / 60 : ""
                  }
                  onChange={(event) =>
                    update(destination.id, true, event.target.value)
                  }
                />
              </label>
              <small>
                {included
                  ? "Une égalité avec le seuil refuse le bien."
                  : "Non filtrée"}
              </small>
            </div>
          );
        })}
      </div>
      <small>
        {includedCount} destination(s) incluse(s) sur {active.length}.
      </small>
    </fieldset>
  );
}

function MetadataInput({
  definition,
  draft,
  setDraft,
}: {
  definition: MetadataDefinition;
  draft: PropertyFilters;
  setDraft: DraftSetter;
}) {
  const value = draft.metadata?.[definition.key];
  const update = (raw: string) => {
    setDraft((current) => {
      const next = clonePropertyFilters(current);
      const metadata = { ...next.metadata };
      if (raw === "") delete metadata[definition.key];
      else if (definition.value_type === "boolean")
        metadata[definition.key] = raw === "true";
      else if (definition.value_type === "number")
        metadata[definition.key] = Number(raw);
      else metadata[definition.key] = raw;
      if (Object.keys(metadata).length > 0) next.metadata = metadata;
      else delete next.metadata;
      return next;
    });
  };
  return (
    <label>
      {metadataLabel(definition.key)}
      {definition.value_type === "boolean" ||
      definition.value_type === "enum" ? (
        <select
          value={value === undefined ? "" : String(value)}
          onChange={(event) => update(event.target.value)}
        >
          <option value="">Tous</option>
          {definition.value_type === "boolean" ? (
            <>
              <option value="true">Oui</option>
              <option value="false">Non</option>
            </>
          ) : (
            definition.enum_values?.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))
          )}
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
          value={value === undefined ? "" : String(value)}
          onChange={(event) => update(event.target.value)}
        />
      )}
    </label>
  );
}

function FilterInput({
  label,
  field,
  draft,
  setDraft,
  step = "1",
  help,
}: {
  label: string;
  field: NumericFilterKey;
  draft: PropertyFilters;
  setDraft: DraftSetter;
  step?: string;
  help?: string;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        min="0"
        step={step}
        value={draft[field] ?? ""}
        onChange={(event) =>
          setDraft((current) => {
            const next = clonePropertyFilters(current);
            if (event.target.value === "") delete next[field];
            else next[field] = Number(event.target.value);
            return next;
          })
        }
      />
      {help && <small>{help}</small>}
    </label>
  );
}

export function prepareFilters(
  draft: PropertyFilters,
  destinations: Destination[],
  definitions: MetadataDefinition[],
): PropertyFilters {
  const next = clonePropertyFilters(draft);
  const activeDestinations = new Set(
    destinations
      .filter((destination) => destination.active)
      .map((destination) => destination.id),
  );
  next.destination_limits = next.destination_limits.filter((limit) =>
    activeDestinations.has(limit.destination_id),
  );
  const activeMetadata = new Set(
    definitions
      .filter(
        (definition) => definition.state === "active" && definition.filterable,
      )
      .map((definition) => definition.key),
  );
  if (next.metadata) {
    next.metadata = Object.fromEntries(
      Object.entries(next.metadata).filter(([key]) => activeMetadata.has(key)),
    );
    if (Object.keys(next.metadata).length === 0) delete next.metadata;
  }
  return next;
}
