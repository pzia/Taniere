import { useCallback, useEffect, useState } from "react";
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
import { ExportDialog } from "./components/ExportDialog";
import { FilterBar } from "./components/FilterBar";
import { PropertyCard } from "./components/PropertyCard";
import { PropertyCoreForm } from "./components/PropertyCoreForm";
import { PropertyEditor } from "./components/PropertyEditor";
import { PropertyMap } from "./components/PropertyMap";
import { SettingsPanel } from "./components/SettingsPanel";
import { loadPreferences, saveViewPreference } from "./preferences";
import type { ViewMode } from "./preferences";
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
  travel_context: "default",
  sort: "updated_desc",
};

export function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [properties, setProperties] = useState<Property[]>([]);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [definitions, setDefinitions] = useState<MetadataDefinition[]>([]);
  const [destinations, setDestinations] = useState<Destination[]>([]);
  const [savedFilters, setSavedFilters] = useState<SavedFilter[]>([]);
  const [jobs, setJobs] = useState<TravelJob[]>([]);
  const [filters, setFilters] = useState<PropertyFilters>(DEFAULT_FILTERS);
  const [selected, setSelected] = useState<PropertyDetail | null>(null);
  const [view, setView] = useState<ViewMode>(() => loadPreferences().view);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [showCreate, setShowCreate] = useState(false);
  const [showExport, setShowExport] = useState(false);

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
    const unauthorized = () => {
      setAuthenticated(false);
      setProperties([]);
      setSelected(null);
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
    Promise.all([loadReference(), loadProperties(DEFAULT_FILTERS)]).catch(
      (caught: unknown) => setError(errorMessage(caught)),
    );
  }, [authenticated, loadProperties, loadReference]);

  const changeView = (next: ViewMode) => {
    setView(next);
    saveViewPreference(next);
  };

  const applyFilters = (next: PropertyFilters) => {
    setFilters(next);
    void loadProperties(next);
  };

  const openProperty = async (id: string) => {
    setError("");
    try {
      const result = await api<{ property: PropertyDetail }>(
        `/api/properties/${id}`,
      );
      setSelected(result.property);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const propertyChanged = useCallback(
    async (property: PropertyDetail) => {
      setSelected(property);
      try {
        await Promise.all([loadProperties(filters), loadReference()]);
      } catch (caught) {
        setError(errorMessage(caught));
      }
    },
    [filters, loadProperties, loadReference],
  );

  const referenceChanged = useCallback(async () => {
    try {
      await Promise.all([loadProperties(filters), loadReference()]);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  }, [filters, loadProperties, loadReference]);

  const saveFilter = async (name: string, next: PropertyFilters) => {
    setError("");
    setFilters(next);
    await loadProperties(next);
    try {
      await api("/api/saved-filters", {
        method: "POST",
        body: { name, filters: next },
      });
      await loadReference();
      setNotice(`Filtre « ${name} » sauvegardé dans D1.`);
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
      setAuthenticated(false);
      setProperties([]);
      setSelected(null);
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
                base D1.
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
  const filterKey = JSON.stringify(filters);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <h1>Taniere</h1>
          <p>Recherche immobilière · {properties.length} résultat(s)</p>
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
            Prévisualiser / Envoyer vers…
          </button>
          <button type="button" onClick={() => void signOut()}>
            Déconnexion
          </button>
        </nav>
      </header>
      <nav className="view-switcher" aria-label="Affichage">
        <button
          type="button"
          className={view === "split" ? "active" : ""}
          onClick={() => changeView("split")}
        >
          Liste + carte
        </button>
        <button
          type="button"
          className={view === "list" ? "active" : ""}
          onClick={() => changeView("list")}
        >
          Liste
        </button>
        <button
          type="button"
          className={view === "map" ? "active" : ""}
          onClick={() => changeView("map")}
        >
          Carte
        </button>
        <button
          type="button"
          className={view === "settings" ? "active" : ""}
          onClick={() => changeView("settings")}
        >
          Configuration
        </button>
      </nav>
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

      {view === "settings" ? (
        <SettingsPanel
          statuses={statuses}
          definitions={definitions}
          destinations={destinations}
          jobs={jobs}
          onReferenceChanged={referenceChanged}
          onClose={() => changeView("split")}
        />
      ) : (
        <>
          <FilterBar
            key={filterKey}
            filters={filters}
            destinations={destinations}
            statuses={statuses}
            definitions={definitions}
            savedFilters={savedFilters}
            onApply={applyFilters}
            onSave={saveFilter}
          />
          {loading && <p role="status">Actualisation du résultat partagé…</p>}
          <div className={`results-layout view-${view}`}>
            {(view === "split" || view === "list") && (
              <main
                className="property-list"
                aria-label="Liste des biens filtrés"
              >
                <section>
                  <h2>Biens localisés ({located.length})</h2>
                  <div className="card-list">
                    {located.map((property) => (
                      <PropertyCard
                        key={property.id}
                        property={property}
                        onOpen={openProperty}
                      />
                    ))}
                  </div>
                </section>
                <section>
                  <h2>Localisation à préciser ({withoutLocation.length})</h2>
                  <div className="card-list">
                    {withoutLocation.map((property) => (
                      <PropertyCard
                        key={property.id}
                        property={property}
                        onOpen={openProperty}
                      />
                    ))}
                  </div>
                </section>
                {properties.length === 0 && !loading && (
                  <p>
                    Aucun bien ne correspond à ce résultat. Vérifiez les seuils
                    stricts et les valeurs inconnues.
                  </p>
                )}
              </main>
            )}
            {(view === "split" || view === "map") && (
              <PropertyMap
                properties={properties}
                destinations={destinations}
              />
            )}
          </div>
        </>
      )}

      {showCreate && (
        <div
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowCreate(false);
          }}
        >
          <section
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-title"
          >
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
                  setSelected(property);
                  await Promise.all([loadProperties(filters), loadReference()]);
                }}
              />
            </div>
          </section>
        </div>
      )}
      {selected && (
        <PropertyEditor
          property={selected}
          statuses={statuses}
          definitions={definitions}
          onChanged={propertyChanged}
          onClose={() => setSelected(null)}
        />
      )}
      {showExport && (
        <ExportDialog
          properties={properties}
          onClose={() => setShowExport(false)}
        />
      )}
    </div>
  );
}
