import { useState } from "react";
import type { FormEvent } from "react";
import { api, errorMessage } from "../api";
import {
  detectAllListingPhotos,
  initialCandidateSelections,
  mergeListingPhotoCandidates,
  selectedDetectedPhotos,
  setAllCandidateSelections,
} from "../shared/listing-photo-collection";
import type {
  CandidateSelections,
  ListingPhotoDetectionFailure,
} from "../shared/listing-photo-collection";
import type {
  ListingPhotoDetectionResult,
  PropertyDetail,
} from "../shared/types";

interface ListingPhotoDetectionPanelProps {
  property: PropertyDetail;
  onChanged: (property: PropertyDetail) => void | Promise<void>;
}

type DetectionBusy = "detect" | "add" | null;

interface DetectionSelectionActionsProps {
  total: number;
  selectedCount: number;
  allSelected: boolean;
  busy: DetectionBusy;
  onToggle: () => void;
  onConfirm: () => void;
}

export function DetectionSelectionActions({
  total,
  selectedCount,
  allSelected,
  busy,
  onToggle,
  onConfirm,
}: DetectionSelectionActionsProps) {
  return (
    <div className="stack-form">
      <div className="button-row">
        <button type="button" disabled={busy !== null} onClick={onToggle}>
          {allSelected ? "Tout désélectionner" : "Tout sélectionner"}
        </button>
        <span className="muted" role="status">
          {selectedCount}/{total} photo(s) sélectionnée(s)
        </span>
      </div>
      <button
        type="button"
        className="primary"
        disabled={busy !== null}
        onClick={onConfirm}
      >
        {busy === "add"
          ? "Association en cours…"
          : "Associer les photos sélectionnées"}
      </button>
    </div>
  );
}

export function ListingPhotoDetectionPanel({
  property,
  onChanged,
}: ListingPhotoDetectionPanelProps) {
  const [urlId, setUrlId] = useState(property.urls.length > 0 ? "all" : "");
  const [url, setUrl] = useState("");
  const [maxUrls, setMaxUrls] = useState("20");
  const [results, setResults] = useState<ListingPhotoDetectionResult[]>([]);
  const [failures, setFailures] = useState<ListingPhotoDetectionFailure[]>([]);
  const [selections, setSelections] = useState<CandidateSelections>({});
  const [failedThumbnails, setFailedThumbnails] = useState<
    Record<string, boolean>
  >({});
  const [busy, setBusy] = useState<DetectionBusy>(null);
  const [progress, setProgress] = useState<{
    completed: number;
    total: number;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const photos = mergeListingPhotoCandidates(results);
  const selectedCount = selectedDetectedPhotos(photos, selections).length;
  const allSelected = photos.length > 0 && selectedCount === photos.length;

  const clearReview = () => {
    setResults([]);
    setFailures([]);
    setSelections({});
    setFailedThumbnails({});
    setProgress(null);
    setError("");
    setNotice("");
  };

  const selectListing = (id: string) => {
    setUrlId(id);
    setUrl(
      id === "all" || id === ""
        ? ""
        : (property.urls.find((listing) => listing.id === id)?.url ?? ""),
    );
    clearReview();
  };

  const detect = async (event: FormEvent) => {
    event.preventDefault();
    setBusy("detect");
    clearReview();
    try {
      if (urlId === "all") {
        if (property.urls.length === 0) {
          setError(
            "Associez au moins une annonce ou fournissez une URL HTTPS.",
          );
          return;
        }
        setProgress({ completed: 0, total: property.urls.length });
        const batch = await detectAllListingPhotos(
          property.urls,
          async (listing, idempotencyKey) => {
            const response = await api<{
              detection: ListingPhotoDetectionResult;
            }>(`/api/properties/${property.id}/photo-detections`, {
              method: "POST",
              body: {
                url: listing.url,
                url_id: listing.id,
                max_urls: Number(maxUrls),
                idempotency_key: idempotencyKey,
              },
            });
            return response.detection;
          },
          () => crypto.randomUUID(),
          (completed, total) => setProgress({ completed, total }),
        );
        const merged = mergeListingPhotoCandidates(batch.results);
        setResults(batch.results);
        setFailures(batch.failures);
        setSelections(initialCandidateSelections(merged));
        if (batch.results.length === 0) {
          setError("Aucune annonce n’a pu être lue.");
        }
      } else {
        const response = await api<{
          detection: ListingPhotoDetectionResult;
        }>(`/api/properties/${property.id}/photo-detections`, {
          method: "POST",
          body: {
            url,
            url_id: urlId || null,
            max_urls: Number(maxUrls),
            idempotency_key: crypto.randomUUID(),
          },
        });
        const nextResults = [response.detection];
        setResults(nextResults);
        setSelections(
          initialCandidateSelections(mergeListingPhotoCandidates(nextResults)),
        );
      }
    } catch (caught) {
      setResults([]);
      setFailures([]);
      setSelections({});
      setError(errorMessage(caught));
    } finally {
      setBusy(null);
      setProgress(null);
    }
  };

  const updateSelection = (
    candidateUrl: string,
    patch: Partial<CandidateSelections[string]>,
  ) => {
    setSelections((current) => ({
      ...current,
      [candidateUrl]: { ...current[candidateUrl]!, ...patch },
    }));
  };

  const confirm = async () => {
    const selected = selectedDetectedPhotos(photos, selections);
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
      for (const photo of selected) {
        const candidate = photo.candidate;
        const selection = selections[candidate.url]!;
        const response = await api<{ property: PropertyDetail }>(
          `/api/properties/${property.id}/photos`,
          {
            method: "POST",
            body: {
              version: latest.version,
              url_id: photo.detection.url_id,
              detection_id: photo.detection.detection_id,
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
      if (added > 0) clearReview();
      setError(
        added > 0
          ? `${added} photo(s) associée(s), puis l’association a été interrompue : ${errorMessage(failure)}`
          : errorMessage(failure),
      );
    } else {
      clearReview();
      setNotice(`${added} photo(s) associée(s) avec leur source.`);
    }
    setBusy(null);
  };

  return (
    <section className="stack-form listing-photo-detection">
      <div>
        <h3>Détecter les photos des annonces</h3>
        <p className="muted">
          Toutes les annonces associées sont lues séquentiellement après votre
          clic. Les cibles privées et blacklistées sont refusées. La détection
          ne modifie ni le bien, ni ses photos, ni sa couverture.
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
              <option value="all">
                Toutes les annonces associées ({property.urls.length})
              </option>
              {property.urls.map((listing) => (
                <option key={listing.id} value={listing.id}>
                  {listing.url}
                </option>
              ))}
              <option value="">URL fournie explicitement</option>
            </select>
          </label>
          {urlId !== "all" && (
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
          )}
          <label>
            Nombre maximal d’URL par annonce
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
            ? progress
              ? `Détection ${progress.completed}/${progress.total}…`
              : "Détection en cours…"
            : urlId === "all"
              ? `Détecter les photos de toutes les annonces (${property.urls.length})`
              : "Détecter les photos de l’annonce"}
        </button>
      </form>
      {failures.length > 0 && (
        <div className="error" role="alert">
          <p>
            {failures.length} annonce(s) en échec de lecture. Les autres
            résultats restent disponibles.
          </p>
          <ul>
            {failures.map((failure) => (
              <li key={failure.listing.id}>
                {failure.listing.url} : {errorMessage(failure.error)}
              </li>
            ))}
          </ul>
        </div>
      )}
      {results.length > 0 && (
        <div className="stack-form">
          <h3>Résultats par annonce</h3>
          {results.map((result) => (
            <details className="technical-details" key={result.detection_id}>
              <summary>
                {result.source_url} · {result.candidates.length} candidate(s)
              </summary>
              <p className="muted">
                Page lue {result.final_url} · HTTP {result.http_status} ·
                détecté le{" "}
                {new Date(result.detected_at).toLocaleString("fr-FR")}
                {result.replayed
                  ? " · résultat rejoué sans nouvelle requête"
                  : ""}
              </p>
              {result.warnings.map((warning) => (
                <p className="warning" key={warning}>
                  {warning}
                </p>
              ))}
            </details>
          ))}
        </div>
      )}
      {results.length > 0 && photos.length === 0 && (
        <p>Aucune photo candidate à associer.</p>
      )}
      {photos.length > 0 && (
        <div className="stack-form">
          <p className="muted">
            Les miniatures sont chargées depuis leurs domaines d’origine dans
            votre navigateur. Aucune image n’est copiée vers un stockage public.
            Les URL dupliquées entre annonces ne sont présentées qu’une fois.
          </p>
          <DetectionSelectionActions
            total={photos.length}
            selectedCount={selectedCount}
            allSelected={allSelected}
            busy={busy}
            onToggle={() =>
              setSelections((current) =>
                setAllCandidateSelections(photos, current, !allSelected),
              )
            }
            onConfirm={() => void confirm()}
          />
          <div className="card-list detection-grid">
            {photos.map((photo, index) => {
              const candidate = photo.candidate;
              const selection = selections[candidate.url] ?? {
                selected: false,
                caption: candidate.alt ?? "",
                position: String(index),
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
                  {photo.sources.length > 1 && (
                    <small>
                      Présente sur {photo.sources.length} annonces ; la première
                      détection sera conservée comme source.
                    </small>
                  )}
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
                  {(candidate.width !== null || candidate.height !== null) && (
                    <small>
                      Dimensions : {candidate.width ?? "?"} ×{" "}
                      {candidate.height ?? "?"}
                    </small>
                  )}
                </article>
              );
            })}
          </div>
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
