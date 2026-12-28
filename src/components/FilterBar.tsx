import { useState } from "react";
import type { FormEvent } from "react";
import type {
  Destination,
  MetadataDefinition,
  MetadataValue,
  PropertyFilters,
  SavedFilter,
  Status,
} from "../shared/types";

interface FilterBarProps {
  filters: PropertyFilters;
  destinations: Destination[];
  statuses: Status[];
  definitions: MetadataDefinition[];
  savedFilters: SavedFilter[];
  onApply: (filters: PropertyFilters) => void;
  onSave: (name: string, filters: PropertyFilters) => void | Promise<void>;
}

const numericKeys = [
  "min_price_eur",
  "max_price_eur",
  "min_surface_m2",
  "max_surface_m2",
  "min_bedrooms",
  "max_bedrooms",
  "min_service_rooms",
  "max_service_rooms",
  "min_convertible_rooms",
  "max_convertible_rooms",
  "min_living_room_m2",
  "max_living_room_m2",
  "min_ceiling_height_m",
  "max_ceiling_height_m",
  "building_year_min",
  "building_year_max",
  "building_age_min",
  "building_age_max",
] as const;

type NumericKey = (typeof numericKeys)[number];

export function FilterBar({
  filters,
  destinations,
  statuses,
  definitions,
  savedFilters,
  onApply,
  onSave,
}: FilterBarProps) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      numericKeys.map((key) => [key, filters[key]?.toString() ?? ""]),
    ),
  );
  const [candidatesOnly, setCandidatesOnly] = useState(filters.candidates_only);
  const [statusCode, setStatusCode] = useState(filters.status_code ?? "");
  const [bedroomsStatus, setBedroomsStatus] = useState(
    filters.bedrooms_status ?? "",
  );
  const [sort, setSort] = useState<string>(filters.sort ?? "updated_desc");
  const [limits, setLimits] = useState<
    Record<string, { included: boolean; minutes: string }>
  >(() =>
    Object.fromEntries(
      destinations
        .filter((destination) => destination.active)
        .map((destination) => {
          const limit = filters.destination_limits.find(
            (candidate) => candidate.destination_id === destination.id,
          );
          return [
            destination.id,
            {
              included: Boolean(limit),
              minutes: limit ? String(limit.max_seconds / 60) : "30",
            },
          ];
        }),
    ),
  );
  const [metadata, setMetadata] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(filters.metadata ?? {}).map(([key, value]) => [
        key,
        String(value),
      ]),
    ),
  );
  const [filterName, setFilterName] = useState("");
  const [busy, setBusy] = useState(false);

  const build = (): PropertyFilters => {
    const result: PropertyFilters = {
      candidates_only: candidatesOnly,
      destination_limits: destinations
        .filter(
          (destination) =>
            destination.active && limits[destination.id]?.included,
        )
        .map((destination) => ({
          destination_id: destination.id,
          max_seconds: Number(limits[destination.id]?.minutes ?? 30) * 60,
        })),
      travel_context: "default",
      sort: sort as PropertyFilters["sort"],
    };
    for (const key of numericKeys) {
      if (values[key]) result[key] = Number(values[key]);
    }
    if (statusCode) result.status_code = statusCode;
    if (bedroomsStatus)
      result.bedrooms_status =
        bedroomsStatus as PropertyFilters["bedrooms_status"];
    const metadataValues: Record<string, MetadataValue> = {};
    for (const definition of definitions.filter(
      (item) => item.state === "active" && item.filterable,
    )) {
      const value = metadata[definition.key];
      if (value === undefined || value === "") continue;
      metadataValues[definition.key] =
        definition.value_type === "number"
          ? Number(value)
          : definition.value_type === "boolean"
            ? value === "true"
            : value;
    }
    if (Object.keys(metadataValues).length > 0)
      result.metadata = metadataValues;
    return result;
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    onApply(build());
  };

  const save = async () => {
    if (!filterName.trim()) return;
    setBusy(true);
    try {
      await onSave(filterName.trim(), build());
      setFilterName("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="filter-bar" open>
      <summary>Filtres et recherche</summary>
      <form onSubmit={submit} className="stack-form">
        <div className="form-grid filter-grid">
          <FilterInput
            label="Prix min (€)"
            field="min_price_eur"
            values={values}
            setValues={setValues}
          />
          <FilterInput
            label="Prix max (€)"
            field="max_price_eur"
            values={values}
            setValues={setValues}
          />
          <FilterInput
            label="Surface min (m²)"
            field="min_surface_m2"
            values={values}
            setValues={setValues}
            step="0.01"
          />
          <FilterInput
            label="Surface max (m²)"
            field="max_surface_m2"
            values={values}
            setValues={setValues}
            step="0.01"
          />
          <FilterInput
            label="Chambres min"
            field="min_bedrooms"
            values={values}
            setValues={setValues}
          />
          <FilterInput
            label="Chambres max"
            field="max_bedrooms"
            values={values}
            setValues={setValues}
          />
          <label>
            Statut des chambres
            <select
              value={bedroomsStatus}
              onChange={(event) => setBedroomsStatus(event.target.value)}
            >
              <option value="">Tous</option>
              <option value="confirmed">Confirmé</option>
              <option value="approximate">Approximatif</option>
              <option value="disputed">Contesté</option>
              <option value="unknown">Inconnu</option>
            </select>
          </label>
          <FilterInput
            label="Chambres de service min"
            field="min_service_rooms"
            values={values}
            setValues={setValues}
          />
          <FilterInput
            label="Pièces convertibles min"
            field="min_convertible_rooms"
            values={values}
            setValues={setValues}
          />
          <FilterInput
            label="Salon min (m²)"
            field="min_living_room_m2"
            values={values}
            setValues={setValues}
            step="0.01"
            help="Minimum inclus : saisissez 25,01 pour exclure exactement 25 m²."
          />
          <FilterInput
            label="Salon max (m²)"
            field="max_living_room_m2"
            values={values}
            setValues={setValues}
            step="0.01"
          />
          <FilterInput
            label="Hauteur min (m)"
            field="min_ceiling_height_m"
            values={values}
            setValues={setValues}
            step="0.01"
          />
          <FilterInput
            label="Année min"
            field="building_year_min"
            values={values}
            setValues={setValues}
          />
          <FilterInput
            label="Année max"
            field="building_year_max"
            values={values}
            setValues={setValues}
          />
          <FilterInput
            label="Âge min"
            field="building_age_min"
            values={values}
            setValues={setValues}
          />
          <FilterInput
            label="Âge max"
            field="building_age_max"
            values={values}
            setValues={setValues}
          />
          <label>
            Statut du bien
            <select
              value={statusCode}
              onChange={(event) => setStatusCode(event.target.value)}
            >
              <option value="">Tous</option>
              {statuses.map((status) => (
                <option key={status.code} value={status.code}>
                  {status.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Tri
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value)}
            >
              <option value="updated_desc">Plus récents</option>
              <option value="price_asc">Prix croissant</option>
              <option value="price_desc">Prix décroissant</option>
              <option value="surface_desc">Surface décroissante</option>
              <option value="numeric_id_asc">Numéro</option>
            </select>
          </label>
        </div>

        <fieldset>
          <legend>Destinations — chaque seuil est strict et indépendant</legend>
          <div className="form-grid">
            {destinations
              .filter((destination) => destination.active)
              .map((destination) => {
                const state = limits[destination.id] ?? {
                  included: false,
                  minutes: "30",
                };
                return (
                  <div key={destination.id} className="destination-filter">
                    <label className="checkbox">
                      <input
                        type="checkbox"
                        checked={state.included}
                        onChange={(event) =>
                          setLimits((current) => ({
                            ...current,
                            [destination.id]: {
                              ...state,
                              included: event.target.checked,
                            },
                          }))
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
                        disabled={!state.included}
                        required={state.included}
                        value={state.minutes}
                        onChange={(event) =>
                          setLimits((current) => ({
                            ...current,
                            [destination.id]: {
                              ...state,
                              minutes: event.target.value,
                            },
                          }))
                        }
                      />
                    </label>
                    {!state.included && <small>Non filtrée</small>}
                  </div>
                );
              })}
          </div>
          <small>
            {Object.values(limits).filter((limit) => limit.included).length}{" "}
            destination(s) incluse(s) sur{" "}
            {destinations.filter((destination) => destination.active).length}.
            Une égalité avec le seuil refuse le bien.
          </small>
        </fieldset>

        {definitions.filter(
          (definition) =>
            definition.state === "active" && definition.filterable,
        ).length > 0 && (
          <fieldset>
            <legend>Métadonnées exactes</legend>
            <div className="form-grid">
              {definitions
                .filter(
                  (definition) =>
                    definition.state === "active" && definition.filterable,
                )
                .map((definition) => (
                  <label key={definition.key}>
                    {definition.key}
                    {definition.value_type === "boolean" ? (
                      <select
                        value={metadata[definition.key] ?? ""}
                        onChange={(event) =>
                          setMetadata((current) => ({
                            ...current,
                            [definition.key]: event.target.value,
                          }))
                        }
                      >
                        <option value="">Tous</option>
                        <option value="true">Oui</option>
                        <option value="false">Non</option>
                      </select>
                    ) : definition.value_type === "enum" ? (
                      <select
                        value={metadata[definition.key] ?? ""}
                        onChange={(event) =>
                          setMetadata((current) => ({
                            ...current,
                            [definition.key]: event.target.value,
                          }))
                        }
                      >
                        <option value="">Tous</option>
                        {definition.enum_values?.map((value) => (
                          <option key={value} value={value}>
                            {value}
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
                        value={metadata[definition.key] ?? ""}
                        onChange={(event) =>
                          setMetadata((current) => ({
                            ...current,
                            [definition.key]: event.target.value,
                          }))
                        }
                      />
                    )}
                  </label>
                ))}
            </div>
          </fieldset>
        )}

        <label className="checkbox">
          <input
            type="checkbox"
            checked={!candidatesOnly}
            onChange={(event) => setCandidatesOnly(!event.target.checked)}
          />{" "}
          Inclure les non-candidats (refusés, archivés et fusionnés)
        </label>
        <div className="button-row">
          <button type="submit" className="primary">
            Appliquer aux liste, carte et export
          </button>
          <button
            type="button"
            onClick={() =>
              onApply({
                candidates_only: true,
                destination_limits: [],
                travel_context: "default",
                sort: "updated_desc",
              })
            }
          >
            Réinitialiser
          </button>
        </div>
      </form>
      <div className="saved-filters">
        <label>
          Filtre enregistré
          <select
            defaultValue=""
            onChange={(event) => {
              const saved = savedFilters.find(
                (candidate) => candidate.id === event.target.value,
              );
              if (saved)
                onApply({
                  ...saved.criteria,
                  candidates_only: saved.candidates_only,
                  destination_limits: saved.destination_limits,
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
          Nom du filtre courant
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
          onClick={save}
        >
          Enregistrer le filtre
        </button>
      </div>
    </details>
  );
}

function FilterInput({
  label,
  field,
  values,
  setValues,
  step = "1",
  help,
}: {
  label: string;
  field: NumericKey;
  values: Record<string, string>;
  setValues: React.Dispatch<React.SetStateAction<Record<string, string>>>;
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
        value={values[field] ?? ""}
        onChange={(event) =>
          setValues((current) => ({ ...current, [field]: event.target.value }))
        }
      />
      {help && <small>{help}</small>}
    </label>
  );
}
