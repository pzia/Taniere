import { useMemo, useState } from "react";
import { exportProperties } from "../shared/export";
import type { Property } from "../shared/types";
import type { EmptyResultKind } from "../shared/ux";
import { EmptyResults } from "./EmptyResults";
import { Modal } from "./Modal";

interface ExportDialogProps {
  properties: Property[];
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
          new File([""], "biens.txt", { type: "text/plain;charset=utf-8" }),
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
  emptyKind: emptyKindProp = null,
  onEmptyAction,
  onClose,
}: ExportDialogProps) {
  const text = useMemo(() => exportProperties(properties), [properties]);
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
      new Blob([text], { type: "text/plain;charset=utf-8" }),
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
        "Copie automatique indisponible : utilisez le téléchargement du fichier.",
      );
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Texte copié dans le presse-papiers.");
    } catch {
      setMessage(
        "Copie refusée ou indisponible : utilisez le téléchargement du fichier.",
      );
    }
  };

  const share = async () => {
    setMessage("");
    if (!capabilities.share) {
      setMessage(
        "Partage natif indisponible : utilisez la copie ou le téléchargement.",
      );
      return;
    }
    try {
      if (capabilities.shareFiles) {
        const file = new File([text], "biens.txt", {
          type: "text/plain;charset=utf-8",
        });
        await navigator.share({
          title: "Sélection de biens",
          text,
          files: [file],
        });
      } else {
        await navigator.share({ title: "Sélection de biens", text });
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      setMessage(
        "Partage refusé ou indisponible : utilisez la copie ou le téléchargement.",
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
          Les adresses seront visibles par les destinataires. Les notes,
          commentaires, métadonnées et URL sont exclus.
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
            <pre className="export-preview" tabIndex={0}>
              {text || "Aucun bien dans le résultat courant."}
            </pre>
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
