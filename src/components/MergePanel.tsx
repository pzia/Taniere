import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage, propertyListPath } from "../api";
import { authorLabels, mergeProposalStatusLabels } from "../shared/labels";
import type { Property, PropertyDetail } from "../shared/types";

interface MergePanelProps {
  property: PropertyDetail;
  onChanged: (property: PropertyDetail) => void | Promise<void>;
}

export function MergePanel({ property, onChanged }: MergePanelProps) {
  const [directory, setDirectory] = useState<Property[]>([]);
  const [targetId, setTargetId] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api<{ properties: Property[] }>(
      propertyListPath({
        candidates_only: false,
        destination_limits: [],
        sort: "numeric_id_asc",
      }),
    )
      .then((result) => {
        if (active) setDirectory(result.properties);
      })
      .catch((caught: unknown) => {
        if (active) setError(errorMessage(caught));
      });
    return () => {
      active = false;
    };
  }, []);

  const propose = async (event: FormEvent) => {
    event.preventDefault();
    const target = directory.find((candidate) => candidate.id === targetId);
    if (!target) {
      setError("Choisissez une fiche cible dans le répertoire.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api("/api/merge-proposals", {
        method: "POST",
        body: {
          source_property_id: property.id,
          target_property_id: target.id,
          source_version: property.version,
          target_version: target.version,
          reason,
        },
      });
      const refreshed = await api<{ property: PropertyDetail }>(
        `/api/properties/${property.id}`,
      );
      await onChanged(refreshed.property);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const review = async (proposalId: string, action: "accept" | "reject") => {
    setBusy(true);
    setError("");
    try {
      const proposal = property.merge_proposals.find(
        (candidate) => candidate.id === proposalId,
      );
      if (!proposal) throw new Error("Proposition introuvable");
      const [source, target] = await Promise.all([
        api<{ property: PropertyDetail }>(
          `/api/properties/${proposal.source_property_id}`,
        ),
        api<{ property: PropertyDetail }>(
          `/api/properties/${proposal.target_property_id}`,
        ),
      ]);
      const message =
        action === "accept"
          ? "Confirmer le rattachement non destructif ? La source sera masquée des candidats, mais toutes ses données seront conservées."
          : "Rejeter cette proposition de doublon ?";
      if (!window.confirm(message)) return;
      const result = await api<{ property: PropertyDetail }>(
        `/api/merge-proposals/${proposalId}/review`,
        {
          method: "POST",
          body: {
            action,
            source_version: source.property.version,
            target_version: target.property.version,
            review_note:
              action === "accept"
                ? "Fusion confirmée dans l’interface"
                : "Doublon non confirmé",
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

  const label = (id: string) => {
    const candidate = directory.find((item) => item.id === id);
    if (candidate)
      return `#${candidate.numeric_id} — ${candidate.address_label}`;
    return directory.length === 0
      ? "Chargement de la fiche…"
      : "Fiche hors du répertoire";
  };

  return (
    <div className="stack-form">
      <section>
        <h3>Proposer un doublon</h3>
        <p className="muted">
          Source :{" "}
          <strong>
            #{property.numeric_id} — {property.address_label}
          </strong>
          . Aucune suppression automatique.
        </p>
        <details className="technical-details">
          <summary>Informations techniques</summary>
          <p className="muted">Version de la source : {property.version}</p>
        </details>
        <form onSubmit={propose} className="stack-form">
          <label>
            Fiche cible
            <select
              required
              value={targetId}
              onChange={(event) => setTargetId(event.target.value)}
            >
              <option value="" disabled>
                Choisir une autre fiche
              </option>
              {directory
                .filter(
                  (candidate) =>
                    candidate.id !== property.id &&
                    !candidate.merged_into_property_id,
                )
                .map((candidate) => (
                  <option key={candidate.id} value={candidate.id}>
                    #{candidate.numeric_id} — {candidate.address_label}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Motif et indices de doublon
            <textarea
              required
              rows={3}
              maxLength={2000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Adresse, photos, annonce, valeurs concordantes ou contradictoires…"
            />
          </label>
          <button type="submit" className="primary" disabled={busy}>
            Créer la proposition
          </button>
        </form>
      </section>
      <section>
        <h3>Propositions liées</h3>
        <div className="card-list">
          {property.merge_proposals.map((proposal) => (
            <article key={proposal.id} className="card compact">
              <strong>
                {mergeProposalStatusLabels[proposal.status]} · proposé par{" "}
                {authorLabels[proposal.proposed_by]}
              </strong>
              <p>
                Source : {label(proposal.source_property_id)}
                <br />
                Cible : {label(proposal.target_property_id)}
                <br />
                {proposal.reason}
              </p>
              {proposal.status === "proposed" && (
                <div className="button-row">
                  <button
                    type="button"
                    className="primary"
                    disabled={busy}
                    onClick={() => review(proposal.id, "accept")}
                  >
                    Accepter le rattachement
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => review(proposal.id, "reject")}
                  >
                    Rejeter
                  </button>
                </div>
              )}
              {proposal.review_note && <p>Revue : {proposal.review_note}</p>}
            </article>
          ))}
          {property.merge_proposals.length === 0 && (
            <p>Aucune proposition pour cette fiche.</p>
          )}
        </div>
      </section>
      {property.merged_into_property_id && (
        <p className="warning">
          Cette fiche source est rattachée à{" "}
          <strong>{label(property.merged_into_property_id)}</strong>. Elle reste
          consultable avec « Inclure les non-candidats ».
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
