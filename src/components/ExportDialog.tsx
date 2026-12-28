import { useMemo, useState } from "react";
import { exportProperties } from "../shared/export";
import type { Property } from "../shared/types";
import { errorMessage } from "../api";

interface ExportDialogProps {
  properties: Property[];
  onClose: () => void;
}

export function ExportDialog({ properties, onClose }: ExportDialogProps) {
  const text = useMemo(() => exportProperties(properties), [properties]);
  const [message, setMessage] = useState("");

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
    try {
      await navigator.clipboard.writeText(text);
      setMessage("Texte copié dans le presse-papiers.");
    } catch (error) {
      setMessage(errorMessage(error));
    }
  };

  const share = async () => {
    setMessage("");
    if (!navigator.share) {
      setMessage(
        "Partage natif indisponible : utilisez la copie ou le téléchargement.",
      );
      return;
    }
    try {
      const file = new File([text], "biens.txt", {
        type: "text/plain;charset=utf-8",
      });
      if (navigator.canShare?.({ files: [file] })) {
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
      setMessage("Partage refusé : utilisez la copie ou le téléchargement.");
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section
        className="modal export-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="export-title"
      >
        <header className="modal-header">
          <h2 id="export-title">Prévisualiser et envoyer</h2>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Fermer"
          >
            ×
          </button>
        </header>
        <p className="warning">
          Les adresses seront visibles par les destinataires. Les notes,
          commentaires, métadonnées et URL sont exclus.
        </p>
        <pre className="export-preview" tabIndex={0}>
          {text || "Aucun bien dans le résultat courant."}
        </pre>
        <p>
          {properties.length} bien(s), dans le même ordre que la liste et la
          carte.
        </p>
        <div className="button-row">
          <button type="button" className="primary" onClick={share}>
            Envoyer vers…
          </button>
          <button type="button" onClick={copy}>
            Copier
          </button>
          <button type="button" onClick={download}>
            Télécharger biens.txt
          </button>
        </div>
        {message && <p role="status">{message}</p>}
      </section>
    </div>
  );
}
