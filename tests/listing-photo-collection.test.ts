import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DetectionSelectionActions } from "../src/components/ListingPhotoDetectionPanel";
import { ListingPanel } from "../src/components/ListingPanel";
import { PropertyEditor } from "../src/components/PropertyEditor";
import { PropertyPhotosPanel } from "../src/components/PropertyPhotosPanel";
import {
  detectAllListingPhotos,
  initialCandidateSelections,
  mergeListingPhotoCandidates,
  selectedDetectedPhotos,
  setAllCandidateSelections,
} from "../src/shared/listing-photo-collection";
import type {
  ListingPhotoDetectionResult,
  PropertyDetail,
  PropertyUrl,
} from "../src/shared/types";
import { propertyFactory } from "./helpers";

const listings: PropertyUrl[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    property_id: "property-photo-collection",
    url: "https://listings.test/first",
    position: 0,
    created_at: "2026-01-01T00:00:00.000Z",
    last_verified_at: null,
    link_status: "unknown",
    availability: "unknown",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    property_id: "property-photo-collection",
    url: "https://listings.test/second",
    position: 1,
    created_at: "2026-01-01T00:00:00.000Z",
    last_verified_at: null,
    link_status: "unknown",
    availability: "unknown",
  },
];

function detection(
  id: string,
  listing: PropertyUrl,
  candidates: Array<{ url: string; alt?: string }>,
): ListingPhotoDetectionResult {
  return {
    detection_id: id,
    property_id: listing.property_id,
    url_id: listing.id,
    source_url: listing.url,
    final_url: listing.url,
    http_status: 200,
    detected_at: "2026-01-01T00:00:00.000Z",
    author: "user",
    warnings: [],
    candidates: candidates.map((candidate, position) => ({
      url: candidate.url,
      page_url: listing.url,
      alt: candidate.alt ?? null,
      position,
      width: null,
      height: null,
    })),
    replayed: false,
  };
}

const property: PropertyDetail = {
  ...propertyFactory({
    id: "property-photo-collection",
    urls: listings,
  }),
  locations: [],
  photos: [],
  comments: [],
  listing_observations: [],
  merge_proposals: [],
};

describe("collecte des photos sur toutes les annonces", () => {
  it("lit séquentiellement chaque annonce avec une clé distincte et du progrès", async () => {
    const events: string[] = [];
    const progress: string[] = [];
    let key = 0;
    const batch = await detectAllListingPhotos(
      listings,
      async (listing, idempotencyKey) => {
        events.push(`start:${listing.id}:${idempotencyKey}`);
        await Promise.resolve();
        events.push(`end:${listing.id}`);
        return detection(`detection-${listing.id}`, listing, [
          { url: `https://images.test/${listing.id}.jpg` },
        ]);
      },
      () => `key-${++key}`,
      (completed, total) => progress.push(`${completed}/${total}`),
    );
    expect(events).toEqual([
      `start:${listings[0]!.id}:key-1`,
      `end:${listings[0]!.id}`,
      `start:${listings[1]!.id}:key-2`,
      `end:${listings[1]!.id}`,
    ]);
    expect(batch.results.map((result) => result.url_id)).toEqual([
      listings[0]!.id,
      listings[1]!.id,
    ]);
    expect(batch.failures).toEqual([]);
    expect(progress).toEqual(["1/2", "2/2"]);
  });

  it("conserve les succès et signale une annonce en échec sans interrompre le lot", async () => {
    const batch = await detectAllListingPhotos(
      listings,
      async (listing) => {
        if (listing.id === listings[0]!.id) throw new Error("Page bloquée");
        return detection("detection-second", listing, [
          { url: "https://images.test/second.jpg" },
        ]);
      },
      () => "unique-key",
    );
    expect(batch.results.map((result) => result.detection_id)).toEqual([
      "detection-second",
    ]);
    expect(batch.failures).toHaveLength(1);
    expect(batch.failures[0]?.listing.id).toBe(listings[0]!.id);
    expect(batch.failures[0]?.error).toEqual(new Error("Page bloquée"));
  });

  it("déduplique les URL tout en conservant la détection utilisée pour confirmation", () => {
    const first = detection("detection-first", listings[0]!, [
      { url: "https://images.test/shared.jpg", alt: "Partagée" },
      { url: "https://images.test/first.jpg" },
    ]);
    const second = detection("detection-second", listings[1]!, [
      { url: "https://images.test/shared.jpg", alt: "Doublon" },
      { url: "https://images.test/second.jpg" },
    ]);
    const photos = mergeListingPhotoCandidates([first, second]);
    expect(photos.map((photo) => photo.candidate.url)).toEqual([
      "https://images.test/shared.jpg",
      "https://images.test/first.jpg",
      "https://images.test/second.jpg",
    ]);
    expect(photos[0]?.detection.detection_id).toBe("detection-first");
    expect(photos[0]?.sources.map((source) => source.detection_id)).toEqual([
      "detection-first",
      "detection-second",
    ]);
    expect(photos[2]?.detection.detection_id).toBe("detection-second");
  });

  it("sélectionne et désélectionne tout sans perdre les textes ni positions", () => {
    const photos = mergeListingPhotoCandidates([
      detection("detection-first", listings[0]!, [
        { url: "https://images.test/first.jpg", alt: "Première" },
        { url: "https://images.test/second.jpg", alt: "Deuxième" },
      ]),
    ]);
    const initial = initialCandidateSelections(photos);
    expect(initial["https://images.test/first.jpg"]).toEqual({
      selected: false,
      caption: "Première",
      position: "0",
    });
    const all = setAllCandidateSelections(photos, initial, true);
    expect(Object.values(all).every((selection) => selection.selected)).toBe(
      true,
    );
    const customized = {
      ...all,
      "https://images.test/first.jpg": {
        ...all["https://images.test/first.jpg"]!,
        caption: "Texte modifié",
        position: "1",
      },
      "https://images.test/second.jpg": {
        ...all["https://images.test/second.jpg"]!,
        position: "0",
      },
    };
    expect(
      selectedDetectedPhotos(photos, customized).map(
        (photo) => photo.candidate.url,
      ),
    ).toEqual([
      "https://images.test/second.jpg",
      "https://images.test/first.jpg",
    ]);
    const none = setAllCandidateSelections(photos, customized, false);
    expect(none["https://images.test/first.jpg"]).toEqual({
      selected: false,
      caption: "Texte modifié",
      position: "1",
    });
  });
});

describe("onglet et actions de gestion des photos", () => {
  it("centralise la gestion dans Photos sans la dupliquer dans Synthèse ou Annonces", () => {
    const editor = renderToStaticMarkup(
      createElement(PropertyEditor, {
        property,
        statuses: [],
        definitions: [],
        onChanged: () => undefined,
        onClose: () => undefined,
      }),
    );
    expect(editor).toContain("Photos (0)");
    expect(editor).toContain("onglet « Photos »");
    expect(editor).not.toContain("Gestion des photos");
    expect(editor).not.toContain("Définir la photo significative");

    const listingsPanel = renderToStaticMarkup(
      createElement(ListingPanel, {
        property,
        onChanged: () => undefined,
      }),
    );
    expect(listingsPanel).not.toContain("Gestion des photos");
    expect(listingsPanel).not.toContain("Détecter les photos");

    const photosPanel = renderToStaticMarkup(
      createElement(PropertyPhotosPanel, {
        property,
        onChanged: () => undefined,
      }),
    );
    expect(photosPanel).toContain("Gestion des photos");
    expect(photosPanel).toContain(
      "Détecter les photos de toutes les annonces (2)",
    );
    expect(photosPanel).toContain(listings[0]!.url);
    expect(photosPanel).toContain(listings[1]!.url);
    expect(photosPanel).toContain("Définir la photo significative");
  });

  it("expose les actions Tout sélectionner et Tout désélectionner", () => {
    const none = renderToStaticMarkup(
      createElement(DetectionSelectionActions, {
        total: 2,
        selectedCount: 0,
        allSelected: false,
        busy: null,
        onToggle: () => undefined,
        onConfirm: () => undefined,
      }),
    );
    expect(none).toContain("Tout sélectionner");
    expect(none).toContain("0/2 photo(s) sélectionnée(s)");
    const all = renderToStaticMarkup(
      createElement(DetectionSelectionActions, {
        total: 2,
        selectedCount: 2,
        allSelected: true,
        busy: null,
        onToggle: () => undefined,
        onConfirm: () => undefined,
      }),
    );
    expect(all).toContain("Tout désélectionner");
    expect(all).toContain("2/2 photo(s) sélectionnée(s)");
  });
});
