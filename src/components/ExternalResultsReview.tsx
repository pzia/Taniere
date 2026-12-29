import { parseExternalPropertyResultsParameters } from "../shared/external-property-results";
import type { ExternalPropertyResultsPayload } from "../shared/external-property-results";
import {
  availabilityStatusLabels,
  bedroomStatusLabels,
} from "../shared/labels";
import type { BusinessActionProposal } from "../shared/types";

const number = new Intl.NumberFormat("fr-FR");
const outcomeLabels: Record<string, string> = {
  created: "Créé",
  attached: "Rattaché",
  already_present: "Déjà présent",
  failed: "Échec",
};
const incompleteLabels: Record<string, string> = {
  property_created_observation_failed: "Bien créé, observation en échec",
};

interface ExecutionOutcome {
  index: number;
  status: string;
  property_id?: string;
  error?: string;
  incomplete?: string;
}

export function ExternalResultsReview({
  proposal,
}: {
  proposal: BusinessActionProposal;
}) {
  let payload: ExternalPropertyResultsPayload;
  try {
    payload = parseExternalPropertyResultsParameters(proposal.parameters);
  } catch (error) {
    return (
      <p className="error" role="alert">
        Paramètres externes illisibles :{" "}
        {error instanceof Error ? error.message : "format invalide"}
      </p>
    );
  }
  const execution = proposal.execution_result as {
    imported_count?: number;
    failed_count?: number;
    write_occurred_count?: number;
    partial?: boolean;
    results?: ExecutionOutcome[];
  } | null;
  return (
    <div className="stack-form external-results-review">
      <p>
        {payload.results.length} résultat(s) pour{" "}
        {payload.context.reference_property_ids.length} bien(s) de référence ·
        quota {payload.context.max_results_per_source} par source.
      </p>
      <details className="technical-details">
        <summary>Contexte de recherche et critères</summary>
        <pre>{JSON.stringify(payload.context, null, 2)}</pre>
      </details>
      {payload.source_errors.length > 0 && (
        <section className="warning" aria-label="Erreurs partielles par source">
          <strong>Erreurs partielles déclarées par l’agent</strong>
          <ul>
            {payload.source_errors.map((error, index) => (
              <li key={`${error.source_key}-${index}`}>
                {error.source_key} · {error.kind} · {error.message} ·{" "}
                {error.retryable ? "nouvel essai possible" : "non réessayable"}
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="card-list">
        {payload.results.map((result, index) => (
          <article
            className="card compact"
            key={`${result.source.url}-${index}`}
          >
            <h5>{result.address_label}</h5>
            <p>
              {result.price_eur === null
                ? "Prix inconnu"
                : `${number.format(result.price_eur)} €`}{" "}
              ·{" "}
              {result.surface_m2 === null
                ? "surface inconnue"
                : `${number.format(result.surface_m2)} m²`}{" "}
              ·{" "}
              {result.bedrooms === null
                ? bedroomStatusLabels[result.bedrooms_status]
                : `${result.bedrooms} chambre(s) · ${bedroomStatusLabels[result.bedrooms_status]}`}
            </p>
            <p>
              Score de similarité {Math.round(result.similarity.score * 100)}
              /100 : {result.similarity.justification}
            </p>
            <p>{result.description ?? "Description non renseignée"}</p>
            <p>
              {result.source.label} · {result.source.observed_at} ·{" "}
              {availabilityStatusLabels[result.source.availability]} · méthode{" "}
              {result.source.extraction_method}
            </p>
            <p>
              Action proposée :{" "}
              {result.review_action === "create"
                ? "créer un bien après double validation"
                : "rattacher à un bien existant après double validation"}
            </p>
            {result.destination_checks.map((check) => {
              const limit = payload.context.destination_limits.find(
                (item) => item.destination_id === check.destination_id,
              );
              return (
                <p key={check.destination_id}>
                  Destination : {Math.round(check.duration_seconds / 60)} min{" "}
                  {limit ? `< ${Math.round(limit.max_seconds / 60)} min` : ""} :{" "}
                  {limit && check.duration_seconds < limit.max_seconds
                    ? "seuil strict respecté"
                    : "seuil non vérifiable"}
                  {check.partial ? " · partiel" : ""}
                  {check.approximate ? " · approximatif" : ""}
                </p>
              );
            })}
            {result.possible_duplicate_property_ids.length > 0 && (
              <p className="warning">
                {result.possible_duplicate_property_ids.length} doublon(s)
                potentiel(s) : import bloqué tant qu’une revue séparée n’a pas
                résolu le rattachement ou la proposition de fusion.
              </p>
            )}
            <details className="technical-details">
              <summary>Source, valeurs brutes et identifiants</summary>
              <p>
                <a
                  href={result.source.url}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  Ouvrir l’annonce source
                </a>
              </p>
              <pre>{JSON.stringify(result.source.raw_values, null, 2)}</pre>
              <p>
                Référence source :{" "}
                {result.source.source_reference ?? "non fournie"}
              </p>
              <p>
                Références du score :{" "}
                {result.similarity.reference_property_ids.join(", ")}
              </p>
              {result.target_property_id && (
                <p>
                  Cible {result.target_property_id} · version{" "}
                  {result.target_version}
                </p>
              )}
              {result.possible_duplicate_property_ids.length > 0 && (
                <p>
                  Doublons possibles :{" "}
                  {result.possible_duplicate_property_ids.join(", ")}
                </p>
              )}
            </details>
          </article>
        ))}
      </div>
      {execution && (
        <section aria-label="Résultat de l’import">
          <h5>Résultat de l’import</h5>
          <p>
            {execution.imported_count ?? 0} importé(s) ·{" "}
            {execution.failed_count ?? 0} échec(s) ·{" "}
            {execution.write_occurred_count ?? 0} écriture(s) effective(s)
            {execution.partial ? " · résultat partiel explicite" : ""}
          </p>
          {execution.results && execution.results.length > 0 && (
            <ul>
              {execution.results.map((outcome) => (
                <li key={outcome.index}>
                  Résultat {outcome.index + 1} :{" "}
                  {outcomeLabels[outcome.status] ?? outcome.status}
                  {outcome.property_id ? ` · ${outcome.property_id}` : ""}
                  {outcome.error ? ` · ${outcome.error}` : ""}
                  {outcome.incomplete
                    ? ` · ${incompleteLabels[outcome.incomplete] ?? outcome.incomplete}`
                    : ""}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
