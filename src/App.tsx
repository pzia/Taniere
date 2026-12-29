import { useCallback, useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import {
  ApiError,
  api,
  authStatus,
  errorMessage,
  login,
  logout,
  propertyListPath,
  restoreSession,
  setup,
} from "./api";
import { EmptyResults } from "./components/EmptyResults";
import { ExportDialog } from "./components/ExportDialog";
import { FilterBar } from "./components/FilterBar";
import { Modal } from "./components/Modal";
import { PropertyCard } from "./components/PropertyCard";
import { PropertyCoreForm } from "./components/PropertyCoreForm";
import { PropertyEditor } from "./components/PropertyEditor";
import { PropertyMap } from "./components/PropertyMap";
import { SettingsPanel } from "./components/SettingsPanel";
import { ViewSwitcher } from "./components/ViewSwitcher";
import {
  isMobileViewport,
  loadPreferences,
  normalizeViewForViewport,
  saveViewPreference,
} from "./preferences";
import type { ViewMode } from "./preferences";
import { resolvePropertyPermalink } from "./shared/permalink";
import { DEFAULT_TRAVEL_CONTEXT } from "./shared/travel-context";
import { emptyResultKind } from "./shared/ux";
import type {
  Destination,
  MetadataDefinition,
  Property,
  PropertyDetail,
  PropertyFilters,
  SavedFilter,
  Status,
  TravelJob,
} from "./shared/types";

const DEFAULT_FILTERS: PropertyFilters = {
  candidates_only: true,
  destination_limits: [],
  travel_context: DEFAULT_TRAVEL_CONTEXT,
  sort: "updated_desc",
};

const ALL_PROPERTIES_FILTERS: PropertyFilters = {
  ...DEFAULT_FILTERS,
  candidates_only: false,
};

export function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [properties, setProperties] = useState<Property[]>([]);
  const [allProperties, setAllProperties] = useState<Property[]>([]);
  const [allPropertiesLoaded, setAllPropertiesLoaded] = useState(false);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [definitions, setDefinitions] = useState<MetadataDefinition[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>([]);
  const [jobs, setJobs] = useState<TravelJob[]>([]);
  const [filters, setFilters] = useState<PropertyFilters>(DEFAULT_FILTERS);
  const [selected, setSelected] = useState<PropertyDetail | null>(null);
  const [returnToMap, setReturnToMap] = useState(false);
  const [activePropertyId, setActivePropertyId] = useState<string | null>(null);
  const [mobileViewport, setMobileViewport] = useState(isMobileViewport);
  const [view, setView] = useState<ViewMode>(
    () => loadPreferences(mobileViewport).view,
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const permalinkHandled = useRef(false);

  const loadProperties = useCallback(async (next: PropertyFilters) => {
    setLoading(true);
    setError("");
    try {
      const result = await api<{ properties: Property[] }>(
        propertyListPath(next),
      );
      setProperties(result.properties);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAllProperties = useCallback(async () => {
    setAllPropertiesLoaded(false);
    try {
      const result = await api<{ properties: Property[] }>(
        propertyListPath(ALL_PROPERTIES_FILTERS),
      );
      setAllProperties(result.properties);
    } finally {
      setAllPropertiesLoaded(true);
    }
  }, []);

  const loadReference = useCallback(async () => {
    const [
      statusResult,
      definitionResult,
      destinationResult,
      savedResult,
      jobResult,
    ] = await Promise.all([
      api<{ statuses: Status[] }>("/api/statuses"),
      api<{ definitions: MetadataDefinition[] }>("/api/metadata-definitions"),
      api<{ destinations: Destination[] }>("/api/destinations"),
      api<{ filters: SavedFilter[] }>("/api/saved-filters"),
      api<{ jobs: TravelJob[] }>("/api/travel-jobs"),
    ]);
    setStatuses(statusResult.statuses);
    setDefinitions(definitionResult.definitions);
    setDestinations(destinationResult.destinations);
    setSavedFilters(savedResult.filters);
    setJobs(jobResult.jobs);
  }, []);

  useEffect(() => {
    let active = true;
    const initialize = async () => {
      try {
        const status = await authStatus();
        if (!active) return;
        setSetupRequired(status.setupRequired);
        if (!status.setupRequired) {
          const valid = await restoreSession();
          if (active) setAuthenticated(valid);
        }
      } catch (caught) {
        if (active) setError(errorMessage(caught));
      } finally {
        if (active) setAuthChecking(false);
      }
    };
    void initialize();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia("(max-width: 720px)");
    const update = () => setMobileViewport(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    const unauthorized = () => {
      permalinkHandled.current = false;
      setAuthenticated(false);
      setProperties([]);
      setAllProperties([]);
      setAllPropertiesLoaded(false);
      setSelected(null);
      setReturnToMap(false);
      setActivePropertyId(null);
      setDestinations([]);
      setSavedFilters([]);
      setJobs([]);
      setError("Session expirée. Veuillez vous reconnecter.");
    };
    window.addEventListener("taniere:unauthorized", unauthorized);
    return () =>
      window.removeEventListener("taniere:unauthorized", unauthorized);
  }, []);

  useEffect(() => {
    if (!authenticated) return;
    setFilters(DEFAULT_FILTERS);
    Promise.all([
      loadReference(),
      loadProperties(DEFAULT_FILTERS),
      loadAllProperties(),
    ]).catch((caught: unknown) => setError(errorMessage(caught)));
  }, [authenticated, loadAllProperties, loadProperties, loadReference]);

  const changeView = (next: ViewMode) => {
    const normalized = normalizeViewForViewport(next, mobileViewport);
    setView(normalized);
    if (normalized !== "settings") saveViewPreference(normalized);
  };
  const activeView = normalizeViewForViewport(view, mobileViewport);

  const applyFilters = (next: PropertyFilters) => {
    setActivePropertyId(null);
    setFilters(next);
    void loadProperties(next);
  };

  const selectProperty = useCallback((id: string) => {
    setActivePropertyId(id);
  }, []);

  const openProperty = useCallback(async (id: string, fromMap = false) => {
    setError("");
    try {
      const result = await api<{ property: PropertyDetail }>(
        `/api/properties/${id}`,
      );
      setReturnToMap(fromMap);
      setSelected(result.property);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, []);

  const openMapProperty = useCallback(
    (id: string) => {
      void openProperty(id, true);
    },
    [openProperty],
  );

  const closeProperty = useCallback(() => {
    setSelected(null);
    setReturnToMap(false);
  }, []);

  const restoreMapFocus = useCallback(() => {
    const marker = Array.from(
      document.querySelectorAll<HTMLElement>(".property-marker"),
    ).find((element) => element.dataset.propertyId === activePropertyId);
    marker?.focus();
  }, [activePropertyId]);

  useEffect(() => {
    if (!authenticated || !allPropertiesLoaded || permalinkHandled.current)
      return;
    const resolution = resolvePropertyPermalink(
      window.location.search,
      allProperties,
    );
    permalinkHandled.current = true;
    if (resolution.status === "none") return;
    if (resolution.status === "invalid") {
      setError("Le permalien Tanière est invalide.");
      return;
    }
    if (resolution.status === "unknown") {
      setError(
        `Le bien #${resolution.numericId} du permalien est introuvable.`,
      );
      return;
    }
    setActivePropertyId(resolution.property.id);
    void openProperty(resolution.property.id);
  }, [authenticated, allProperties, allPropertiesLoaded, openProperty]);

  const propertyChanged = useCallback(
    async (property: PropertyDetail) => {
      setSelected(property);
      try {
        await Promise.all([
          loadProperties(filters),
          loadReference(),
          loadAllProperties(),
        ]);
      } catch (caught) {
        setError(errorMessage(caught));
      }
    },
    [filters, loadAllProperties, loadProperties, loadReference],
  );

  const referenceChanged = useCallback(async () => {
    try {
      await Promise.all([
        loadProperties(filters),
        loadReference(),
        loadAllProperties(),
      ]);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, [filters, loadAllProperties, loadProperties, loadReference]);

  const saveFilter = async (name: string, next: PropertyFilters) => {
    setError("");
    setActivePropertyId(null);
    setFilters(next);
    await loadProperties(next);
    try {
      await api("/api/saved-filters", {
        method: "POST",
        body: { name, filters: next },
      });
      await loadReference();
      setNotice(`Filtre « ${name} » enregistré.`);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const submitLogin = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      await login(password);
      setPassword("");
      setAuthenticated(true);
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === "setup_required")
        setSetupRequired(true);
      setError(errorMessage(caught));
    }
  };

  const submitSetup = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    try {
      await setup(password, confirmPassword);
      setPassword("");
      setConfirmPassword("");
      setSetupRequired(false);
      setAuthenticated(true);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 409) {
        setSetupRequired(false);
        setPassword("");
        setConfirmPassword("");
      }
      setError(errorMessage(caught));
    }
  };

  const signOut = async () => {
    try {
      await logout();
    } finally {
      permalinkHandled.current = false;
      setAuthenticated(false);
      setProperties([]);
      setAllProperties([]);
      setAllPropertiesLoaded(false);
      setSelected(null);
      setReturnToMap(false);
      setActivePropertyId(null);
      setStatuses([]);
      setDefinitions([]);
      setDestinations([]);
      setSavedFilters([]);
      setJobs([]);
      setShowCreate(false);
      setShowExport(false);
      changeView("split");
    }
  };

  if (authChecking)
    return (
      <main className="centered">
        <p>Vérification de la session…</p>
      </main>
    );
  if (!authenticated) {
    return (
      <main className="login-layout">
        <section className="login-card">
          <h1>Taniere</h1>
          <p>Recherche immobilière personnelle à Paris</p>
          {setupRequired ? (
            <form onSubmit={submitSetup} className="stack-form">
              <p className="warning">
                Première connexion : créez le mot de passe du compte unique.
                Cette initialisation est définitive sans intervention sur la
                base de données.
              </p>
              <label>
                Nouveau mot de passe
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={200}
                  autoFocus
                  autoComplete="new-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
                <small>Entre 12 et 200 caractères.</small>
              </label>
              <label>
                Confirmer le mot de passe
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={200}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                />
              </label>
              <button type="submit" className="primary">
                Créer le compte et se connecter
              </button>
            </form>
          ) : (
            <form onSubmit={submitLogin} className="stack-form">
              <label>
                Mot de passe unique
                <input
                  type="password"
                  required
                  autoFocus
                  autoComplete="current-password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </label>
              <button type="submit" className="primary">
                Se connecter
              </button>
            </form>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <small>
            Session HttpOnly, SameSite=Strict et protection CSRF. Aucune donnée
            métier n’est écrite dans le stockage local.
          </small>
        </section>
      </main>
    );
  }

  const located = properties.filter((property) => property.location);
  const withoutLocation = properties.filter((property) => !property.location);
  const emptyKind = allPropertiesLoaded
    ? emptyResultKind(
        allProperties.length,
        allProperties.filter((property) => property.is_candidate).length,
        properties.length,
        filters.candidates_only !== false,
      )
    : null;
  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="app-title">
          <h1>Taniere</h1>
          <p>{properties.length} résultat(s)</p>
        </div>
        <nav className="app-actions" aria-label="Actions principales">
          <button
            type="button"
            className="primary"
            onClick={() => setShowCreate(true)}
          >
            Nouveau bien
          </button>
          <button type="button" onClick={() => setShowExport(true)}>
            Exporter ({properties.length})
          </button>
          <details className="secondary-menu">
            <summary aria-label="Menu secondaire">Menu</summary>
            <div className="secondary-menu-panel">
              <button
                type="button"
                className={activeView === "settings" ? "active" : ""}
                onClick={(event) => {
                  event.currentTarget
                    .closest("details")
                    ?.removeAttribute("open");
                  changeView("settings");
                }}
              >
                Configuration
              </button>
              <button type="button" onClick={() => void signOut()}>
                Déconnexion
              </button>
            </div>
          </details>
        </nav>
      </header>
      <ViewSwitcher
        view={activeView}
        mobile={mobileViewport}
        onChange={changeView}
      />
      {error && (
        <p className="error global-message" role="alert">
          {error}
          <button
            type="button"
            onClick={() => setError("")}
            aria-label="Fermer l’erreur"
          >
            ×
          </button>
        </p>
      )}
      {notice && (
        <p className="notice global-message" role="status">
          {notice}
          <button
            type="button"
            onClick={() => setNotice("")}
            aria-label="Fermer la notification"
          >
            ×
          </button>
        </p>
      )}

      <FilterBar
        filters={filters}
        destinations={destinations}
        statuses={statuses}
        definitions={definitions}
        savedFilters={savedFilters}
        hidden={activeView === "settings"}
        mobile={mobileViewport}
        onApply={applyFilters}
        onSave={saveFilter}
      />
      {activeView === "settings" ? (
        <SettingsPanel
          statuses={statuses}
          definitions={definitions}
          destinations={destinations}
          jobs={jobs}
          onReferenceChanged={referenceChanged}
          onClose={() => changeView(loadPreferences(mobileViewport).view)}
        />
      ) : (
        <>
          {loading && <p role="status">Actualisation du résultat partagé…</p>}
          {emptyKind && !loading && !showExport && (
            <EmptyResults
              kind={emptyKind}
              onCreate={() => setShowCreate(true)}
              onReset={() => applyFilters(DEFAULT_FILTERS)}
              onIncludeNonCandidates={() =>
                applyFilters({ ...filters, candidates_only: false })
              }
            />
          )}
          {properties.length > 0 && (
            <div className={`results-layout view-${activeView}`}>
              {(activeView === "split" || activeView === "list") && (
                <main
                  className="property-list"
                  aria-label="Liste des biens filtrés"
                >
                  {located.length > 0 && (
                    <section>
                      <h2>Biens localisés ({located.length})</h2>
                      <div className="card-list">
                        {located.map((property) => (
                          <PropertyCard
                            key={property.id}
                            property={property}
                            selected={activePropertyId === property.id}
                            onSelect={selectProperty}
                            onOpen={openProperty}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                  {withoutLocation.length > 0 && (
                    <section>
                      <h2>
                        Localisation à préciser ({withoutLocation.length})
                      </h2>
                      <div className="card-list">
                        {withoutLocation.map((property) => (
                          <PropertyCard
                            key={property.id}
                            property={property}
                            selected={activePropertyId === property.id}
                            onSelect={selectProperty}
                            onOpen={openProperty}
                          />
                        ))}
                      </div>
                    </section>
                  )}
                </main>
              )}
              {(activeView === "split" || activeView === "map") && (
                <PropertyMap
                  properties={properties}
                  destinations={destinations}
                  statuses={statuses}
                  selectedId={activePropertyId}
                  onSelect={selectProperty}
                  onOpen={openMapProperty}
                />
              )}
            </div>
          )}
        </>
      )}

      {showCreate && (
        <Modal labelledBy="create-title" onClose={() => setShowCreate(false)}>
          <header className="modal-header">
            <h2 id="create-title">Nouveau bien</h2>
            <button
              type="button"
              className="icon-button"
              onClick={() => setShowCreate(false)}
              aria-label="Fermer"
            >
              ×
            </button>
          </header>
          <div className="modal-body">
            <PropertyCoreForm
              property={null}
              statuses={statuses}
              onCancel={() => setShowCreate(false)}
              onSaved={async (property) => {
                setShowCreate(false);
                setReturnToMap(false);
                setSelected(property);
                await Promise.all([
                  loadProperties(filters),
                  loadReference(),
                  loadAllProperties(),
                ]);
              }}
            />
          </div>
        </Modal>
      )}
      {selected && (
        <PropertyEditor
          key={selected.id}
          property={selected}
          statuses={statuses}
          definitions={definitions}
          onChanged={propertyChanged}
          onClose={closeProperty}
          returnToMap={returnToMap}
          onRestoreFocus={returnToMap ? restoreMapFocus : undefined}
        />
      )}
      {showExport && (
        <ExportDialog
          properties={properties}
          origin={window.location.origin}
          emptyKind={emptyKind}
          onEmptyAction={() => {
            setShowExport(false);
            if (emptyKind === "empty-database") setShowCreate(true);
            else if (emptyKind === "no-matches") applyFilters(DEFAULT_FILTERS);
            else if (emptyKind === "non-candidates")
              applyFilters({ ...filters, candidates_only: false });
          }}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  );
}
