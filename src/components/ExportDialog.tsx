import { useMemo, useState } from "react";
import { exportProperties, shareProperties } from "../shared/export";
import type { Property } from "../shared/types";
import type { EmptyResultKind } from "../shared/ux";
import { EmptyResults } from "./EmptyResults";
import { Modal } from "./Modal";

interface ExportDialogProps {
  properties: Property[];
  origin?: string;
  emptyKind?: EmptyResultKind | null;
  onEmptyAction?: () => void;
  onClose: () => void;
}

export interface ExportCapabilities {
  share: boolean;
  shareFiles: boolean;
  clipboard: boolean;
}

export function detectExportCapabilities(
  browserNavigator: Navigator | undefined,
): ExportCapabilities {
  const share = typeof browserNavigator?.share === "function";
  let shareFiles = false;
  if (
    share &&
    typeof browserNavigator?.canShare === "function" &&
    typeof File !== "undefined"
  ) {
    try {
      shareFiles = browserNavigator.canShare({
        files: [
          new File([""], "partage-taniere.txt", {
            type: "text/plain;charset=utf-8",
          }),
        ],
      });
    } catch {
      shareFiles = false;
    }
  }
  return {
    share,
    shareFiles,
    clipboard: typeof browserNavigator?.clipboard?.writeText === "function",
  };
}

export function ExportDialog({
  properties,
  origin: originProp,
  emptyKind: emptyKindProp = null,
  onEmptyAction,
  onClose,
}: ExportDialogProps) {
  const origin =
    originProp ??
    (typeof window === "undefined"
      ? "http://localhost"
      : window.location.origin);
  const fileText = useMemo(() => exportProperties(properties), [properties]);
  const shareText = useMemo(
    () => shareProperties(properties, origin),
    [properties, origin],
  );
  const emptyKind = properties.length === 0 ? emptyKindProp : null;
  const [message, setMessage] = useState("");
  const [capabilities] = useState(() =>
    detectExportCapabilities(
      typeof navigator === "undefined" ? undefined : navigator,
    ),
  );
  const primaryAction = capabilities.share
    ? "share"
    : capabilities.clipboard
      ? "copy"
      : "download";

  const download = () => {
    const url = URL.createObjectURL(
      new Blob([fileText], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "biens.txt";
    link.click();
    URL.revokeObjectURL(url);
    setMessage("Fichier biens.txt téléchargé.");
  };

  const copy = async () => {
    setMessage("");
    if (!capabilities.clipboard) {
      setMessage(
        "Copie automatique indisponible : utilisez le partage natif ou sélectionnez le texte de l’aperçu ciblé.",
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(shareText);
      setMessage("Texte de partage copié dans le presse-papiers.");
    } catch {
      setMessage(
        "Copie refusée ou indisponible : sélectionnez le texte de l’aperçu ciblé.",
      );
    }
  };

  const share = async () => {
    setMessage("");
    if (!capabilities.share) {
      setMessage(
        "Partage natif indisponible : utilisez la copie ou sélectionnez le texte de l’aperçu ciblé.",
      );
      return;
    }
    try {
      if (capabilities.shareFiles) {
        const file = new File([shareText], "partage-taniere.txt", {
          type: "text/plain;charset=utf-8",
        });
        await navigator.share({
          title: "Sélection de biens Tanière",
          text: shareText,
          files: [file],
        });
      } else {
        await navigator.share({
          title: "Sélection de biens Tanière",
          text: shareText,
        });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage(
        "Partage refusé ou indisponible : utilisez la copie ou sélectionnez le texte de l’aperçu ciblé.",
      );
    }
  };

  return (
    <Modal
      labelledBy="export-title"
      onClose={onClose}
      className="export-dialog"
    >
      <header className="modal-header">
        <h2 id="export-title">Prévisualiser et exporter</h2>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label="Fermer"
        >
          ×
        </button>
      </header>
      <div className="modal-body export-body">
        <p className="warning">
          Les adresses seront visibles par les destinataires. Le partage ciblé
          ajoute descriptions, localisations, permaliens Tanière et URL
          d’annonces ; les notes, commentaires et métadonnées personnalisées
          sont exclus. Le fichier standard conserve son contenu actuel, sans
          description, permalien ni URL d’annonce.
        </p>
        {emptyKind ? (
          <EmptyResults
            kind={emptyKind}
            onCreate={onEmptyAction ?? onClose}
            onReset={onEmptyAction ?? onClose}
            onIncludeNonCandidates={onEmptyAction ?? onClose}
          />
        ) : (
          <>
            <section aria-labelledby="share-preview-title">
              <h3 id="share-preview-title">Partage ciblé</h3>
              <p>
                Utilisé par « Envoyer vers » et « Copier ». Le partage de
                fichier joint <code>partage-taniere.txt</code>.
              </p>
              <pre className="export-preview" tabIndex={0}>
                {shareText || "Aucun bien dans le résultat courant."}
              </pre>
            </section>
            <details className="technical-details">
              <summary>Contenu du fichier standard biens.txt</summary>
              <pre className="export-preview" tabIndex={0}>
                {fileText || "Aucun bien dans le résultat courant."}
              </pre>
            </details>
            <p>
              {properties.length} bien(s), dans le même ordre que la liste et la
              carte.
            </p>
            <div className="button-row">
              {capabilities.share && (
                <button
                  type="button"
                  className={primaryAction === "share" ? "primary" : undefined}
                  onClick={share}
                >
                  Envoyer vers…
                </button>
              )}
              <button
                type="button"
                className={primaryAction === "copy" ? "primary" : undefined}
                onClick={() => void copy()}
              >
                Copier
              </button>
              <button
                type="button"
                className={primaryAction === "download" ? "primary" : undefined}
                onClick={download}
              >
                Télécharger biens.txt
              </button>
            </div>
          </>
        )}
        {message && <p role="status">{message}</p>}
      </div>
    </Modal>
  );
}
