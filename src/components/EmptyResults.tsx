import { useId } from "react";
import type { EmptyResultKind } from "../shared/ux";

const CONTENT: Record<
  EmptyResultKind,
  { title: string; description: string; action: string }
> = {
  "empty-database": {
    title: "Aucun bien enregistré",
    description:
      "La base ne contient encore aucun bien. Créez le premier pour commencer.",
    action: "Nouveau bien",
  },
  "no-matches": {
    title: "Aucun résultat pour ces filtres",
    description:
      "Aucun bien ne correspond aux critères appliqués. Réinitialisez-les pour retrouver les candidats.",
    action: "Réinitialiser les filtres",
  },
  "non-candidates": {
    title: "Tous les biens sont masqués par le filtre candidat",
    description:
      "Les biens enregistrés ne sont pas candidats. Incluez-les pour les consulter sans modifier leur statut.",
    action: "Inclure les non-candidats",
  },
};

interface EmptyResultsProps {
  kind: EmptyResultKind;
  onCreate: () => void;
  onReset: () => void;
  onIncludeNonCandidates: () => void;
}

export function EmptyResults({
  kind,
  onCreate,
  onReset,
  onIncludeNonCandidates,
}: EmptyResultsProps) {
  const content = CONTENT[kind];
  const titleId = useId();
  const action =
    kind === "empty-database"
      ? onCreate
      : kind === "no-matches"
        ? onReset
        : onIncludeNonCandidates;
  return (
    <section className="empty-state card" aria-labelledby={titleId}>
      <div role="status" aria-live="polite">
        <h2 id={titleId}>{content.title}</h2>
        <p>{content.description}</p>
      </div>
      <button type="button" className="primary" onClick={action}>
        {content.action}
      </button>
    </section>
  );
}
