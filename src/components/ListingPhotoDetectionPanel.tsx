import { useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage } from "../api";
import type {
  ListingPhotoDetectionResult,
  PropertyDetail,
} from "../shared/types";

interface ListingPhotoDetectionPanelProps {
  property: PropertyDetail;
  onChanged: (property: PropertyDetail) => void | Promise<void>;
}

interface CandidateSelection {
  selected: boolean;
  caption: string;
  position: string;
}

export function ListingPhotoDetectionPanel({
  property,
  onChanged,
}: ListingPhotoDetectionPanelProps) {
  const [urlId, setUrlId] = useState(property.urls[0]?.id ?? "");
  const [url, setUrl] = useState(property.urls[0]?.url ?? "");
  const [maxUrls, setMaxUrls] = useState("20");
  const [result, setResult] = useState<ListingPhotoDetectionResult | null>(
    null,
  );
  const [selections, setSelections] = useState<
    Record<string, CandidateSelection>
  >({});
  const [failedThumbnails, setFailedThumbnails] = useState<
    Record<string, boolean>
  >({});
  const [busy, setBusy] = useState<"detect" | "add" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const selectListing = (id: string) => {
    setUrlId(id);
    setUrl(property.urls.find((listing) => listing.id === id)?.url ?? "");
    setResult(null);
    setSelections({});
    setFailedThumbnails({});
    setError("");
    setNotice("");
  };

  const detect = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("detect");
    setFailedThumbnails({});
    setError("");
    setNotice("");
    try {
      const response = await api<{ detection: ListingPhotoDetectionResult }>(
        `/api/properties/${property.id}/photo-detections`,
        {
          method: "POST",
          body: {
            url,
            url_id: urlId || null,
            max_urls: Number(maxUrls),
            idempotency_key: crypto.randomUUID(),
          },
        },
      );
      setResult(response.detection);
      setSelections(
        Object.fromEntries(
          response.detection.candidates.map((candidate) => [
            candidate.url,
            {
              selected: false,
              caption: candidate.alt ?? "",
              position: String(candidate.position),
            },
          ]),
        ),
      );
    } catch (caught) {
      setResult(null);
      setSelections({});
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
    }
  };

  const updateSelection = (
    candidateUrl: string,
    patch: Partial<CandidateSelection>,
  ) => {
    setSelections((current) => ({
      ...current,
      [candidateUrl]: { ...current[candidateUrl]!, ...patch },
    }));
  };

  const confirm = async () => {
    if (!result) return;
    const selected = result.candidates
      .filter((candidate) => selections[candidate.url]?.selected)
      .sort(
        (left, right) =>
          Number(selections[left.url]?.position) -
          Number(selections[right.url]?.position),
      );
    if (selected.length === 0) {
      setError("Sélectionnez au moins une photo candidate.");
      return;
    }
    setBusy("add");
    setError("");
    setNotice("");
    let latest = property;
    let added = 0;
    let failure: unknown = null;
    try {
      for (const candidate of selected) {
        const selection = selections[candidate.url]!;
        const response = await api<{ property: PropertyDetail }>(
          `/api/properties/${property.id}/photos`,
          {
            method: "POST",
            body: {
              version: latest.version,
              url_id: result.url_id,
              detection_id: result.detection_id,
              url: candidate.url,
              caption:
                selection.caption.trim() ||
                candidate.alt ||
                "Photo de l’annonce",
              position: Number(selection.position),
            },
          },
        );
        latest = response.property;
        added += 1;
      }
    } catch (caught) {
      failure = caught;
    }
    if (added > 0 || !failure) {
      try {
        await onChanged(latest);
      } catch (caught) {
        failure ??= caught;
      }
    }
    if (failure) {
      setError(
        added > 0
          ? `${added} photo(s) associée(s), puis l’association a été interrompue : ${errorMessage(failure)}`
          : errorMessage(failure),
      );
      if (added > 0) {
        setResult(null);
        setSelections({});
      }
    } else {
      setNotice(`${added} photo(s) associée(s) avec leur source.`);
      setResult(null);
      setSelections({});
    }
    setBusy(null);
  };

  return (
    <section className="stack-form listing-photo-detection">
      <div>
        <h3>Détecter les photos de l’annonce</h3>
        <p className="muted">
          La lecture externe démarre uniquement après votre clic. Les cibles
          privées et blacklistées sont refusées. La détection ne modifie ni le
          bien, ni ses photos, ni sa couverture.
        </p>
      </div>
      <form onSubmit={detect} className="stack-form">
        <div className="form-grid">
          <label>
            Annonce source
            <select
              value={urlId}
              onChange={(event) => selectListing(event.target.value)}
            >
              <option value="">URL fournie explicitement</option>
              {property.urls.map((listing) => (
                <option key={listing.id} value={listing.id}>
                  {listing.url}
                </option>
              ))}
            </select>
          </label>
          <label>
            URL HTTPS de la page
            <input
              required
              type="url"
              pattern="https://.*"
              maxLength={1000}
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              placeholder="https://annonce.exemple/bien"
            />
          </label>
          <label>
            Nombre maximal d’URL
            <input
              required
              type="number"
              min="1"
              max="50"
              step="1"
              value={maxUrls}
              onChange={(event) => setMaxUrls(event.target.value)}
            />
          </label>
        </div>
        <button type="submit" className="primary" disabled={busy !== null}>
          {busy === "detect"
            ? "Détection en cours…"
            : "Détecter les photos de l’annonce"}
        </button>
      </form>
      {result && (
        <div className="stack-form">
          <p className="muted">
            Annonce {result.source_url} · page lue {result.final_url} · HTTP{" "}
            {result.http_status} · détecté le{" "}
            {new Date(result.detected_at).toLocaleString("fr-FR")}
            {result.replayed ? " · résultat rejoué sans nouvelle requête" : ""}
          </p>
          {result.warnings.map((warning) => (
            <p className="warning" key={warning}>
              {warning}
            </p>
          ))}
          <p className="muted">
            Les miniatures sont chargées depuis leurs domaines d’origine dans
            votre navigateur. Aucune image n’est copiée vers un stockage public.
          </p>
          {result.candidates.length === 0 ? (
            <p>Aucune photo candidate à associer.</p>
          ) : (
            <div className="card-list detection-grid">
              {result.candidates.map((candidate) => {
                const selection = selections[candidate.url] ?? {
                  selected: false,
                  caption: candidate.alt ?? "",
                  position: String(candidate.position),
                };
                return (
                  <article className="card compact" key={candidate.url}>
                    {failedThumbnails[candidate.url] ? (
                      <div
                        className="detection-thumbnail detection-thumbnail-fallback"
                        role="img"
                        aria-label="Miniature indisponible"
                      >
                        Miniature indisponible
                      </div>
                    ) : (
                      <img
                        className="detection-thumbnail"
                        src={candidate.url}
                        alt={selection.caption || "Photo candidate"}
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedThumbnails((current) => ({
                            ...current,
                            [candidate.url]: true,
                          }))
                        }
                      />
                    )}
                    <label className="checkbox">
                      <input
                        type="checkbox"
                        checked={selection.selected}
                        onChange={(event) =>
                          updateSelection(candidate.url, {
                            selected: event.target.checked,
                          })
                        }
                      />{" "}
                      Sélectionner cette photo
                    </label>
                    <p className="muted detection-url">{candidate.url}</p>
                    <p className="muted detection-url">
                      Page source : {candidate.page_url}
                    </p>
                    <label>
                      Texte alternatif
                      <input
                        maxLength={500}
                        value={selection.caption}
                        onChange={(event) =>
                          updateSelection(candidate.url, {
                            caption: event.target.value,
                          })
                        }
                      />
                    </label>
                    <label>
                      Position
                      <input
                        required
                        type="number"
                        min="0"
                        max="1000"
                        step="1"
                        value={selection.position}
                        onChange={(event) =>
                          updateSelection(candidate.url, {
                            position: event.target.value,
                          })
                        }
                      />
                    </label>
                    {(candidate.width !== null ||
                      candidate.height !== null) && (
                      <small>
                        Dimensions : {candidate.width ?? "?"} ×{" "}
                        {candidate.height ?? "?"}
                      </small>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          {result.candidates.length > 0 && (
            <button
              type="button"
              className="primary"
              disabled={busy !== null}
              onClick={() => void confirm()}
            >
              {busy === "add"
                ? "Association en cours…"
                : "Associer les photos sélectionnées"}
            </button>
          )}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
