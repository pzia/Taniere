import type {
  ListingPhotoCandidate,
  ListingPhotoDetectionResult,
  PropertyUrl,
} from "./types";

export interface ListingPhotoDetectionFailure {
  listing: PropertyUrl;
  error: unknown;
}

export interface ListingPhotoDetectionBatch {
  results: ListingPhotoDetectionResult[];
  failures: ListingPhotoDetectionFailure[];
}

export interface DetectedListingPhoto {
  candidate: ListingPhotoCandidate;
  detection: ListingPhotoDetectionResult;
  sources: ListingPhotoDetectionResult[];
}

export interface CandidateSelection {
  selected: boolean;
  caption: string;
  position: string;
}

export type CandidateSelections = Record<string, CandidateSelection>;

export async function detectAllListingPhotos(
  listings: PropertyUrl[],
  detect: (
    listing: PropertyUrl,
    idempotencyKey: string,
  ) => Promise<ListingPhotoDetectionResult>,
  createIdempotencyKey: () => string,
  onProgress?: (completed: number, total: number) => void,
): Promise<ListingPhotoDetectionBatch> {
  const results: ListingPhotoDetectionResult[] = [];
  const failures: ListingPhotoDetectionFailure[] = [];
  for (const [index, listing] of listings.entries()) {
    try {
      results.push(await detect(listing, createIdempotencyKey()));
    } catch (error) {
      failures.push({ listing, error });
    }
    onProgress?.(index + 1, listings.length);
  }
  return { results, failures };
}

export function mergeListingPhotoCandidates(
  results: ListingPhotoDetectionResult[],
): DetectedListingPhoto[] {
  const photos = new Map<string, DetectedListingPhoto>();
  for (const detection of results) {
    for (const candidate of detection.candidates) {
      const existing = photos.get(candidate.url);
      if (existing) {
        if (
          !existing.sources.some(
            (source) => source.detection_id === detection.detection_id,
          )
        ) {
          existing.sources.push(detection);
        }
        continue;
      }
      photos.set(candidate.url, {
        candidate,
        detection,
        sources: [detection],
      });
    }
  }
  return [...photos.values()];
}

export function initialCandidateSelections(
  photos: DetectedListingPhoto[],
): CandidateSelections {
  return Object.fromEntries(
    photos.map((photo, index) => [
      photo.candidate.url,
      {
        selected: false,
        caption: photo.candidate.alt ?? "",
        position: String(index),
      },
    ]),
  );
}

export function setAllCandidateSelections(
  photos: DetectedListingPhoto[],
  current: CandidateSelections,
  selected: boolean,
): CandidateSelections {
  const initials = initialCandidateSelections(photos);
  return Object.fromEntries(
    photos.map((photo) => {
      const url = photo.candidate.url;
      return [url, { ...(current[url] ?? initials[url]!), selected }];
    }),
  );
}

export function selectedDetectedPhotos(
  photos: DetectedListingPhoto[],
  selections: CandidateSelections,
): DetectedListingPhoto[] {
  return photos
    .filter((photo) => selections[photo.candidate.url]?.selected)
    .sort(
      (left, right) =>
        Number(selections[left.candidate.url]?.position) -
        Number(selections[right.candidate.url]?.position),
    );
}
