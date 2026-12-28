import { useState } from "react";
import type { PropertyPhoto } from "../shared/types";

function safeHttpsUrl(value: string): string | null {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.username === "" &&
      url.password === ""
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export function coverPhotoState(
  photo: PropertyPhoto | null,
  failedUrl: string | null,
): "missing" | "unavailable" | "ready" {
  if (!photo) return "missing";
  if (!safeHttpsUrl(photo.url) || failedUrl === photo.url) return "unavailable";
  return "ready";
}

export function CoverPhoto({
  photo,
  className = "",
}: {
  photo: PropertyPhoto | null;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = photo ? safeHttpsUrl(photo.url) : null;
  const state = coverPhotoState(photo, failedUrl);
  if (state !== "ready" || !photo || !url) {
    return (
      <div
        className={`cover-photo cover-photo-fallback ${className}`.trim()}
        role="img"
        aria-label={
          photo
            ? "Photo significative indisponible"
            : "Aucune photo significative"
        }
      >
        <span>
          {photo ? "Photo indisponible" : "Aucune photo significative"}
        </span>
      </div>
    );
  }
  return (
    <figure className={`cover-photo ${className}`.trim()}>
      <img
        src={url}
        alt={photo.caption ?? "Photo significative du bien"}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(photo.url)}
      />
      {photo.caption && <figcaption>{photo.caption}</figcaption>}
    </figure>
  );
}
