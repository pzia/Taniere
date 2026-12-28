import { useEffect, useState } from "react";
import { api, errorMessage } from "../api";
import {
  DVF_SCORE_LABELS,
  DVF_DEFAULT_SCORING_PROFILE,
  type DvfComparablesHistoryEntry,
  type DvfComparablesResult,
  type DvfScoreKey,
  type DvfScoringProfile,
} from "../shared/dvf-comparables";
import type { PropertyDetail } from "../shared/types";

const confidenceLabels = {
  low: "Faible",
  medium: "Moyenne",
  high: "Élevée",
};

const cacheLabels = {
  miss: "calcul nouveau",
  hit: "cache de résultat",
  recalculated: "recalculé",
  extract_refreshed: "extrait actualisé",
  idempotent_replay: "rejeu idempotent",
};

const numberFormat = new Intl.NumberFormat("fr-FR");

function formatDate(value: string | null): string {
  if (!value) return "non disponible";
  return new Date(value).toLocaleString("fr-FR");
}

function defaultProfile(): DvfScoringProfile {
  return {
    ...DVF_DEFAULT_SCORING_PROFILE,
    weights: { ...DVF_DEFAULT_SCORING_PROFILE.weights },
  };
}

export function ComparablesPanel({ property }: { property: PropertyDetail }) {
  const [result, setResult] = useState<DvfComparablesResult | null>(null);
  const [history, setHistory] = useState<DvfComparablesHistoryEntry[]>([]);
  const [limit, setLimit] = useState(5);
  const [profile, setProfile] = useState<DvfScoringProfile>(defaultProfile);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"recalculate" | "refresh" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const response = await api<{
          result: DvfComparablesResult;
          history: DvfComparablesHistoryEntry[];
        }>(`/api/properties/${property.id}/comparables`);
        if (cancelled) return;
        setResult(response.result);
        setHistory(response.history);
      } catch (caught) {
        if (!cancelled) setError(errorMessage(caught));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [property.id]);

  const weightsTotal = Object.values(profile.weights).reduce(
    (sum, weight) => sum + weight,
    0,
  );
  const activeTotal = Object.entries(profile.weights).reduce(
    (sum, [key, weight]) =>
      sum + (key === "price" && !profile.include_price ? 0 : weight),
    0,
  );
  const validProfile = weightsTotal === 100 && activeTotal > 0;

  const recalculate = async (refreshExtract: boolean) => {
    setBusy(refreshExtract ? "refresh" : "recalculate");
    setError("");
    try {
      const response = await api<{
        result: DvfComparablesResult;
        history: DvfComparablesHistoryEntry[];
      }>(`/api/properties/${property.id}/comparables/recompute`, {
        method: "POST",
        body: {
          version: property.version,
          limit,
          profile,
          force_recalc: true,
          refresh_extract: refreshExtract,
          idempotency_key: crypto.randomUUID(),
        },
      });
      setResult(response.result);
      setHistory(response.history);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  const updateWeight = (key: DvfScoreKey, value: number) => {
    setProfile((current) => ({
      ...current,
      weights: { ...current.weights, [key]: value },
    }));
  };

  return (
    <section className="comparables-panel" aria-labelledby="comparables-title">
      <div className="section-heading">
        <div>
          <h3 id="comparables-title">Ventes DVF comparables</h3>
          <p className="muted">
            Aide à l’estimation à partir de ventes conclues. Distances
            approximatives calculées depuis les centres de parcelles.
          </p>
        </div>
        <label>
          Nombre de résultats
          <select
            value={limit}
            onChange={(event) => setLimit(Number(event.target.value))}
          >
            {Array.from({ length: 8 }, (_, index) => index + 3).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
      </div>

      <details className="comparables-advanced">
        <summary>Paramètres avancés de scoring</summary>
        <div className="form-grid three">
          {(Object.keys(DVF_SCORE_LABELS) as DvfScoreKey[]).map((key) => (
            <label key={key}>
              Poids — {DVF_SCORE_LABELS[key]}
              <input
                type="number"
                min="0"
                max="100"
                step="1"
                value={profile.weights[key]}
                onChange={(event) =>
                  updateWeight(key, Number(event.target.value))
                }
              />
            </label>
          ))}
          <label>
            Rayon maximal (m)
            <input
              type="number"
              min="500"
              max="20000"
              step="500"
              value={profile.max_distance_m}
              onChange={(event) =>
                setProfile((current) => ({
                  ...current,
                  max_distance_m: Number(event.target.value),
                }))
              }
            />
          </label>
          <label>
            Période (mois)
            <input
              type="number"
              min="12"
              max="60"
              step="12"
              value={profile.period_months}
              onChange={(event) =>
                setProfile((current) => ({
                  ...current,
                  period_months: Number(event.target.value),
                }))
              }
            />
          </label>
          <label>
            Type DVF par défaut
            <select
              value={profile.local_type}
              onChange={(event) =>
                setProfile((current) => ({
                  ...current,
                  local_type: Number(event.target.value) as 1 | 2,
                }))
              }
            >
              <option value={2}>Appartement</option>
              <option value={1}>Maison</option>
            </select>
          </label>
        </div>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={profile.include_price}
            onChange={(event) =>
              setProfile((current) => ({
                ...current,
                include_price: event.target.checked,
              }))
            }
          />
          Inclure la proximité de prix (désactivée par défaut pour éviter un
          biais circulaire)
        </label>
        <p className={validProfile ? "muted" : "error"} role="status">
          Somme des poids : {weightsTotal}/100 · poids actifs : {activeTotal}
          {validProfile
            ? " ; les points sont normalisés sur 100."
            : " ; ajustez les poids avant de recalculer."}
        </p>
      </details>

      <div className="button-row">
        <button
          type="button"
          className="primary"
          disabled={Boolean(busy) || loading || !validProfile}
          onClick={() => void recalculate(false)}
        >
          {busy === "recalculate" ? "Recalcul en cours…" : "Recalculer"}
        </button>
        <button
          type="button"
          disabled={Boolean(busy) || loading || !validProfile}
          onClick={() => void recalculate(true)}
        >
          {busy === "refresh"
            ? "Actualisation de l’extrait…"
            : "Actualiser l’extrait DVF"}
        </button>
      </div>
      <p className="muted">
        « Recalculer » réutilise un extrait brut encore valide. « Actualiser
        l’extrait DVF » interroge à nouveau les livraisons sources.
      </p>

      {loading && <p role="status">Chargement ou calcul des comparables…</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}

      {result && (
        <>
          <article className="card compact" aria-live="polite">
            <strong>
              {result.cache_hit ? "Résultat en cache" : "Résultat calculé"} : « 
              {cacheLabels[result.cache_state]} »
            </strong>
            <p>
              Calcul du {formatDate(result.calculated_at)} · extrait du{" "}
              {formatDate(result.extract_refreshed_at)} · algorithme{" "}
              <code>{result.algorithm_version}</code>
            </p>
            <p>
              Confiance globale {confidenceLabels[result.confidence.level]} (
              {Math.round(result.confidence.score * 100)} / 100) ·{" "}
              {result.comparables.length} résultat(s)
            </p>
            <details>
              <summary>Facteurs de confiance</summary>
              <ul>
                {result.confidence.factors.map((factor) => (
                  <li key={factor}>{factor}</li>
                ))}
              </ul>
            </details>
          </article>

          {result.warnings.length > 0 && (
            <aside className="card compact" aria-label="Avertissements DVF">
              <strong>Avertissements</strong>
              <ul>
                {result.warnings.map((warning, index) => (
                  <li key={`${warning.code}-${index}`}>
                    {warning.message}
                    {warning.count ? ` (${warning.count})` : ""}
                  </li>
                ))}
              </ul>
            </aside>
          )}

          {!loading && result.comparables.length === 0 && (
            <p className="empty-state">
              Aucun comparable pertinent dans le rayon et la période configurés.
            </p>
          )}

          <div className="card-list">
            {result.comparables.map((comparable) => (
              <article
                className="card"
                key={`${comparable.resource_id}-${comparable.id_mutation}-${comparable.numero_disposition}`}
              >
                <div className="section-heading">
                  <div>
                    <h4>
                      #{comparable.rank} · {comparable.score}/100 ·{" "}
                      {comparable.address}
                    </h4>
                    <p className="muted">
                      Mutation {comparable.id_mutation} / disposition{" "}
                      {comparable.numero_disposition} ·{" "}
                      {comparable.date_mutation}
                    </p>
                  </div>
                  <strong>{numberFormat.format(comparable.price_eur)} €</strong>
                </div>
                <p>
                  {comparable.surface_m2 === null
                    ? "Surface réelle bâtie indisponible"
                    : `${numberFormat.format(comparable.surface_m2)} m² (${comparable.surface_origin})`}{" "}
                  ·{" "}
                  {comparable.price_per_m2 === null
                    ? "prix au m² indisponible"
                    : `${numberFormat.format(comparable.price_per_m2)} €/m²`}{" "}
                  · {numberFormat.format(comparable.distance_m)} m approximatifs
                </p>
                <p className="muted">
                  {comparable.room_count === null
                    ? "Pièces non renseignées"
                    : `${comparable.room_count} pièce(s)`}{" "}
                  · {comparable.lot_count} lot(s) · {comparable.delivery_title}{" "}
                  · livraison <code>{comparable.delivery}</code>
                </p>
                <p className="muted">{comparable.price_per_m2_rule}</p>
                {comparable.price_observations_eur.length > 1 && (
                  <p className="muted">
                    Prix sources conservés :{" "}
                    {comparable.price_observations_eur
                      .map((price) => `${numberFormat.format(price)} €`)
                      .join(" ; ")}
                  </p>
                )}
                <details>
                  <summary>Détail des sous-scores</summary>
                  <ul>
                    {comparable.subscores.map((subscore) => (
                      <li key={subscore.key}>
                        <strong>{subscore.label}</strong> : {subscore.points}{" "}
                        points · poids {subscore.normalized_weight}% · score
                        brut {Math.round(subscore.score * 100)}% —{" "}
                        {subscore.detail}
                      </li>
                    ))}
                  </ul>
                </details>
                {comparable.warnings.length > 0 && (
                  <ul>
                    {comparable.warnings.map((warning, index) => (
                      <li key={`${warning.code}-${index}`}>
                        {warning.message}
                      </li>
                    ))}
                  </ul>
                )}
                <p>
                  <a
                    href={comparable.source_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Source officielle DVF ({comparable.resource_id})
                  </a>
                </p>
              </article>
            ))}
          </div>

          <details>
            <summary>Sources et état du cache brut</summary>
            <ul>
              {result.sources.map((source) => (
                <li key={source.resource_id}>
                  {source.title} ·{" "}
                  {source.status === "ok"
                    ? `${source.row_count} ligne(s), extrait ${source.extract_cache_hit ? "en cache" : "renouvelé"}`
                    : `indisponible : ${source.error}`}
                </li>
              ))}
            </ul>
          </details>

          <details>
            <summary>Historique des calculs ({history.length})</summary>
            {history.length === 0 ? (
              <p className="muted">Aucun calcul historisé.</p>
            ) : (
              <ul>
                {history.map((entry) => (
                  <li key={entry.id}>
                    {formatDate(entry.calculated_at)} · version du bien{" "}
                    {entry.property_version} · {entry.comparable_count}{" "}
                    comparable(s) · confiance{" "}
                    {confidenceLabels[entry.confidence_level]} ·{" "}
                    <code>{entry.algorithm_version}</code> · {entry.author}
                  </li>
                ))}
              </ul>
            )}
          </details>

          <p className="muted">
            {result.attribution}. Les données détaillées restent dans
            l’application authentifiée et ne sont pas indexées.
          </p>
        </>
      )}
    </section>
  );
}
