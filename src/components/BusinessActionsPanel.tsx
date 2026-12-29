import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage } from "../api";
import { EXTERNAL_PROPERTY_RESULTS_ACTION_KEY } from "../shared/external-property-results";
import {
  authorLabels,
  businessActionDefinitionOperationLabels,
  businessActionDefinitionStatusLabels,
  businessActionStatusLabel,
  businessActionStatusLabels,
  businessActionTargetLabels,
} from "../shared/labels";
import type {
  BusinessAction,
  BusinessActionAudit,
  BusinessActionDefinitionProposal,
  BusinessActionProposal,
} from "../shared/types";

import { ExternalResultsReview } from "./ExternalResultsReview";

const defaultSchema = JSON.stringify(
  {
    type: "object",
    properties: {
      label: { type: "string", minLength: 1, maxLength: 200 },
    },
    required: ["label"],
    additionalProperties: false,
  },
  null,
  2,
);

export function BusinessActionsPanel({
  onReferenceChanged,
}: {
  onReferenceChanged?: () => void | Promise<void>;
} = {}) {
  const [actions, setActions] = useState<BusinessAction[]>([]);
  const [proposals, setProposals] = useState<BusinessActionProposal[]>([]);
  const [definitionProposals, setDefinitionProposals] = useState<
    BusinessActionDefinitionProposal[]
  >([]);
  const [editing, setEditing] = useState<BusinessAction | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    setError("");
    try {
      const [actionResult, proposalResult, definitionResult] =
        await Promise.all([
          api<{ actions: BusinessAction[] }>("/api/business-actions"),
          api<{ proposals: BusinessActionProposal[] }>(
            "/api/business-action-proposals",
          ),
          api<{ proposals: BusinessActionDefinitionProposal[] }>(
            "/api/business-action-definition-proposals",
          ),
        ]);
      setActions(actionResult.actions);
      setProposals(proposalResult.proposals);
      setDefinitionProposals(definitionResult.proposals);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  }, []);

  const changeProposals = useCallback(async () => {
    await reload();
    await onReferenceChanged?.();
  }, [onReferenceChanged, reload]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <div className="stack-form">
      <header className="section-header">
        <div>
          <h3>Actions métiers et revue</h3>
          <p className="muted">
            L’agent propose une intention ou une définition. Seul l’utilisateur
            peut l’administrer, l’accepter, la modifier, la refuser ou
            déclencher son exécution.
          </p>
        </div>
        <button type="button" onClick={() => void reload()}>
          Actualiser
        </button>
      </header>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status">Chargement du catalogue et des propositions…</p>
      ) : (
        <>
          <section className="card stack-form">
            <h4>
              {editing ? "Modifier une action" : "Nouvelle action déclarative"}
            </h4>
            <ActionForm
              key={editing ? `${editing.key}-${editing.version}` : "new"}
              action={editing ?? undefined}
              onSaved={async () => {
                setEditing(null);
                await reload();
              }}
              onCancel={() => setEditing(null)}
            />
          </section>
          <section className="stack-form">
            <h4>Catalogue ({actions.length})</h4>
            {actions.map((action) => (
              <article className="card" key={`${action.key}-${action.version}`}>
                <div className="section-header">
                  <div>
                    <h4>{action.name}</h4>
                    <p>{action.description}</p>
                  </div>
                  <button type="button" onClick={() => setEditing(action)}>
                    Modifier
                  </button>
                </div>
                <details className="technical-details">
                  <summary>Informations techniques</summary>
                  <p className="muted">
                    Clé {action.key} · Version {action.version} · cible{" "}
                    {businessActionTargetLabels[action.target]} ·{" "}
                    {action.active ? "Active" : "Inactive"} · exécuteur{" "}
                    {action.executor_key ?? "aucun"} ·{" "}
                    {action.executor_status === "available"
                      ? "disponible après revue"
                      : "intégration requise"}
                  </p>
                  <pre>{JSON.stringify(action.parameter_schema, null, 2)}</pre>
                </details>
              </article>
            ))}
          </section>
          <section className="stack-form">
            <h4>
              Définitions proposées par l’agent ({definitionProposals.length})
            </h4>
            {definitionProposals.length === 0 && (
              <p className="muted">
                Aucune proposition de création, modification ou activation.
              </p>
            )}
            {definitionProposals.map((proposal) => (
              <DefinitionProposalCard
                key={`${proposal.id}-${proposal.version}`}
                proposal={proposal}
                onChanged={reload}
              />
            ))}
          </section>
          <section className="stack-form">
            <h4>Propositions à revoir ({proposals.length})</h4>
            {proposals.length === 0 && (
              <p className="muted">Aucune proposition enregistrée.</p>
            )}
            {proposals.map((proposal) => (
              <ProposalCard
                key={`${proposal.id}-${proposal.version}`}
                proposal={proposal}
                actionName={
                  actions.find((action) => action.key === proposal.action_key)
                    ?.name ?? proposal.action_key
                }
                onChanged={changeProposals}
              />
            ))}
          </section>
        </>
      )}
    </div>
  );
}

export function DefinitionProposalCard({
  proposal,
  onChanged,
}: {
  proposal: BusinessActionDefinitionProposal;
  onChanged: () => Promise<void>;
}) {
  const [reviewNote, setReviewNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [audit, setAudit] = useState<BusinessActionAudit[] | null>(null);

  const review = async (action: "accept" | "reject") => {
    setBusy(true);
    setError("");
    try {
      await api(
        `/api/business-action-definition-proposals/${proposal.id}/review`,
        {
          method: "POST",
          body: {
            version: proposal.version,
            action,
            ...(reviewNote.trim() ? { review_note: reviewNote.trim() } : {}),
          },
        },
      );
      setReviewNote("");
      await onChanged();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const showAudit = async () => {
    setError("");
    try {
      const result = await api<{ audit: BusinessActionAudit[] }>(
        `/api/business-action-audit?definition_proposal_id=${proposal.id}`,
      );
      setAudit(result.audit);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  return (
    <article className="card stack-form">
      <div className="section-header">
        <div>
          <h4>
            {businessActionDefinitionOperationLabels[proposal.operation]} ·{" "}
            {proposal.action_key}
          </h4>
          <p>
            Statut{" "}
            <strong>
              {businessActionDefinitionStatusLabels[proposal.status]}
            </strong>{" "}
            · par {authorLabels[proposal.proposed_by]}
          </p>
        </div>
        <button type="button" onClick={() => void showAudit()}>
          Audit
        </button>
      </div>
      <p>{proposal.justification}</p>
      <p className="muted">
        Version de la proposition {proposal.version} · version de l’action{" "}
        {proposal.action_version ?? "nouvelle"}
      </p>
      <details className="technical-details">
        <summary>Définition proposée</summary>
        <pre>{JSON.stringify(proposal.definition, null, 2)}</pre>
      </details>
      {proposal.status === "proposed" && (
        <label>
          Note de revue (facultative)
          <textarea
            rows={3}
            maxLength={1000}
            value={reviewNote}
            onChange={(event) => setReviewNote(event.target.value)}
          />
        </label>
      )}
      {proposal.review_note && <p>Note de revue : {proposal.review_note}</p>}
      {proposal.status === "proposed" && (
        <div className="button-row">
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void review("accept")}
          >
            Appliquer la définition
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void review("reject")}
          >
            Refuser
          </button>
        </div>
      )}
      {audit && (
        <div>
          <h5>Journal d’audit</h5>
          <ul>
            {audit.map((entry) => (
              <li key={entry.id}>
                {entry.created_at} · {authorLabels[entry.author]} ·{" "}
                {businessActionStatusLabel(entry.status)}
                <pre>{JSON.stringify(entry.details, null, 2)}</pre>
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}

function ActionForm({
  action,
  onSaved,
  onCancel,
}: {
  action?: BusinessAction;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState({
    key: action?.key ?? "",
    name: action?.name ?? "",
    description: action?.description ?? "",
    target: action?.target ?? "global",
    active: action?.active ?? true,
    executor_key: action?.executor_key ?? "",
    schema: action
      ? JSON.stringify(action.parameter_schema, null, 2)
      : defaultSchema,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const parameterSchema = JSON.parse(form.schema) as unknown;
      await api(
        action
          ? `/api/business-actions/${action.key}`
          : "/api/business-actions",
        {
          method: action ? "PATCH" : "POST",
          body: {
            key: form.key,
            name: form.name,
            description: form.description,
            target: form.target,
            active: form.active,
            executor_key: form.executor_key || null,
            parameter_schema: parameterSchema,
            ...(action ? { version: action.version } : {}),
          },
        },
      );
      setNotice(
        action
          ? "Action mise à jour. Les propositions antérieures conserveront leur version."
          : "Action enregistrée et immédiatement visible par le MCP si elle est active.",
      );
      if (!action) {
        setForm((state) => ({ ...state, key: "", name: "", description: "" }));
      }
      await onSaved();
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
          Clé stable
          <input
            required
            disabled={Boolean(action)}
            pattern="[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)*"
            maxLength={120}
            value={form.key}
            onChange={(event) =>
              setForm((state) => ({ ...state, key: event.target.value }))
            }
            placeholder="custom.action"
          />
        </label>
        <label>
          Nom
          <input
            required
            maxLength={120}
            value={form.name}
            onChange={(event) =>
              setForm((state) => ({ ...state, name: event.target.value }))
            }
          />
        </label>
        <label>
          Cible
          <select
            value={form.target}
            onChange={(event) =>
              setForm((state) => ({
                ...state,
                target: event.target.value as "property" | "global",
              }))
            }
          >
            <option value="global">Globale</option>
            <option value="property">Bien immobilier</option>
          </select>
        </label>
        <label>
          Identifiant d’exécuteur
          <input
            list="business-executor-options"
            pattern="[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)*"
            maxLength={120}
            value={form.executor_key}
            onChange={(event) =>
              setForm((state) => ({
                ...state,
                executor_key: event.target.value,
              }))
            }
            placeholder="future.action ou vide"
          />
          <datalist id="business-executor-options">
            <option value="property.add_comment" />
          </datalist>
          <small>
            Vide ou identifiant futur = intégration requise, sauf pour l’action
            native property.enrich_address dont la clé métier résout
            l’exécuteur. property.add_comment est aussi autorisé pour un bien ;
            aucune URL ni aucun code n’est accepté.
          </small>
        </label>
      </div>
      <label>
        Description
        <textarea
          required
          maxLength={2000}
          value={form.description}
          onChange={(event) =>
            setForm((state) => ({
              ...state,
              description: event.target.value,
            }))
          }
        />
      </label>
      <label>
        Schéma JSON des paramètres
        <textarea
          required
          rows={12}
          spellCheck={false}
          value={form.schema}
          onChange={(event) =>
            setForm((state) => ({ ...state, schema: event.target.value }))
          }
        />
        <small>
          Objet JSON Schema strict ; scalaires et tableaux uniquement, sans code
          ni URL d’exécution.
        </small>
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={form.active}
          onChange={(event) =>
            setForm((state) => ({ ...state, active: event.target.checked }))
          }
        />{" "}
        Action active et visible par le MCP
      </label>
      <div className="button-row">
        <button type="submit" className="primary" disabled={busy}>
          {action ? "Enregistrer la version" : "Créer l’action"}
        </button>
        {action && (
          <button type="button" onClick={onCancel} disabled={busy}>
            Annuler
          </button>
        )}
      </div>
      {notice && <p className="notice">{notice}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export function ProposalCard({
  proposal,
  actionName,
  onChanged,
}: {
  proposal: BusinessActionProposal;
  actionName: string;
  onChanged: () => Promise<void>;
}) {
  const [parameters, setParameters] = useState(
    JSON.stringify(proposal.parameters, null, 2),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [audit, setAudit] = useState<BusinessActionAudit[] | null>(null);

  const review = async (
    action: "accept" | "modify" | "reject",
    withParameters = false,
  ) => {
    setBusy(true);
    setError("");
    try {
      await api(`/api/business-action-proposals/${proposal.id}/review`, {
        method: "POST",
        body: {
          version: proposal.version,
          action,
          ...(withParameters
            ? { parameters: JSON.parse(parameters) as unknown }
            : {}),
        },
      });
      await onChanged();
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const execute = async () => {
    setBusy(true);
    setError("");
    try {
      await api(`/api/business-action-proposals/${proposal.id}/execute`, {
        method: "POST",
        body: { version: proposal.version },
      });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      await onChanged();
      setBusy(false);
    }
  };

  const showAudit = async () => {
    setError("");
    try {
      const result = await api<{ audit: BusinessActionAudit[] }>(
        `/api/business-action-audit?proposal_id=${proposal.id}`,
      );
      setAudit(result.audit);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const externalResults =
    proposal.action_key === EXTERNAL_PROPERTY_RESULTS_ACTION_KEY;

  return (
    <article className="card stack-form">
      <div className="section-header">
        <div>
          <h4>{actionName}</h4>
          <p>
            Statut{" "}
            <strong>{businessActionStatusLabels[proposal.status]}</strong> · par{" "}
            {authorLabels[proposal.proposed_by]}
          </p>
        </div>
        <button type="button" onClick={() => void showAudit()}>
          Audit
        </button>
      </div>
      <p>{proposal.justification}</p>
      <details className="technical-details">
        <summary>Informations techniques</summary>
        <p className="muted">
          Clé de l’action {proposal.action_key}
          <br />
          Version de l’action {proposal.action_version} · version de la
          proposition {proposal.version}
          <br />
          Preuves :{" "}
          {proposal.evidence.map((item) => item.reference).join(", ") ||
            "aucune"}
          <br />
          Cibles : {JSON.stringify(proposal.target_versions)}
        </p>
      </details>
      {externalResults ? (
        <>
          <ExternalResultsReview proposal={proposal} />
          {proposal.status === "proposed" && (
            <details className="technical-details">
              <summary>Modifier les paramètres JSON</summary>
              <label>
                Paramètres à valider ou modifier
                <textarea
                  rows={7}
                  spellCheck={false}
                  value={parameters}
                  onChange={(event) => setParameters(event.target.value)}
                />
              </label>
            </details>
          )}
        </>
      ) : proposal.status === "proposed" ? (
        <label>
          Paramètres à valider ou modifier
          <textarea
            rows={7}
            spellCheck={false}
            value={parameters}
            onChange={(event) => setParameters(event.target.value)}
          />
        </label>
      ) : (
        <pre>{JSON.stringify(proposal.parameters, null, 2)}</pre>
      )}
      {proposal.review_note && <p>Note de revue : {proposal.review_note}</p>}
      {proposal.error_message && (
        <p className="error" role="alert">
          {proposal.error_message}
        </p>
      )}
      <div className="button-row">
        {proposal.status === "proposed" && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void review("modify", true)}
            >
              {externalResults
                ? "Enregistrer la modification JSON"
                : "Enregistrer la modification"}
            </button>
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => void review("accept")}
            >
              Accepter
            </button>
          </>
        )}
        {proposal.status === "accepted" && (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void execute()}
          >
            {externalResults
              ? "Importer après validation"
              : "Exécuter maintenant"}
          </button>
        )}
        {["proposed", "accepted", "integration_required"].includes(
          proposal.status,
        ) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void review("reject")}
          >
            Refuser
          </button>
        )}
      </div>
      {proposal.status === "integration_required" && (
        <p className="warning">
          Intention sans exécuteur autorisé : aucune exécution ne peut être
          simulée. Ajoutez une intégration par une nouvelle version de l’action.
        </p>
      )}
      {audit && (
        <div>
          <h5>Journal d’audit</h5>
          <ul>
            {audit.map((entry) => (
              <li key={entry.id}>
                {entry.created_at} · {authorLabels[entry.author]} ·{" "}
                {businessActionStatusLabel(entry.status)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </article>
  );
}
