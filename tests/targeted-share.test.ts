import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ExportDialog } from "../src/components/ExportDialog";
import {
  exportProperties,
  formatPropertyBullet,
  shareProperties,
} from "../src/shared/export";
import {
  propertyPermalink,
  resolvePropertyPermalink,
} from "../src/shared/permalink";
import type {
  PropertyLocation,
  PropertyUrl,
  TravelDestination,
} from "../src/shared/types";
import { propertyFactory } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

const listings: PropertyUrl[] = [
  {
    id: "url-b",
    property_id: "property-share",
    url: "https://listings.test/b",
    position: 1,
    created_at: "2026-01-01T00:00:00.000Z",
    last_verified_at: null,
    link_status: "unknown",
    availability: "unknown",
  },
  {
    id: "url-a",
    property_id: "property-share",
    url: "https://listings.test/a",
    position: 0,
    created_at: "2026-01-01T00:00:00.000Z",
    last_verified_at: null,
    link_status: "unknown",
    availability: "unknown",
  },
];

const currentLocation: PropertyLocation = {
  id: "location-share",
  property_id: "property-share",
  normalized_address: "12 rue de l’Exemple, 75011 Paris",
  latitude: 48.85321,
  longitude: 2.34567,
  uncertainty_radius_m: 150,
  precision: "approximate",
  source: "fixture",
  source_reference: null,
  reason: "Localisation de test",
  status: "current",
  reported_confidence: null,
  validated_confidence: 1,
  verified_by_user: true,
  author: "user",
  created_at: "2026-01-01T00:00:00.000Z",
  reviewed_at: null,
  review_note: null,
  evidence: [],
};

function sharedProperty() {
  return propertyFactory({
    id: "property-share",
    numeric_id: 42,
    description: "  Appartement\nlumineux  ",
    location: currentLocation,
    urls: listings,
    user_notes: "note-utilisateur-privée",
    agent_notes: "note-agent-privée",
    metadata: [
      {
        definition_key: "storage.cellar",
        value: "métadonnée-privée",
        source: "fixture",
        confidence: null,
        value_type: "text",
        unit: null,
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
  });
}

describe("partage ciblé des biens", () => {
  it("ajoute description, localisation, permalien et annonces sans notes ni métadonnées", () => {
    const property = sharedProperty();
    const text = shareProperties([property], "https://taniere.test");

    expect(text).toContain("Description : Appartement lumineux");
    expect(text).toContain(
      "Localisation : 12 rue de l’Exemple, 75011 Paris — 48.85321, 2.34567",
    );
    expect(text).toContain("précision approximative");
    expect(text).toContain("rayon d’incertitude ± 150 m");
    expect(text).toContain("Fiche Tanière : https://taniere.test/?bien=42");
    expect(text.indexOf("https://listings.test/a")).toBeLessThan(
      text.indexOf("https://listings.test/b"),
    );
    expect(text).not.toContain("note-utilisateur-privée");
    expect(text).not.toContain("note-agent-privée");
    expect(text).not.toContain("métadonnée-privée");
  });

  it("conserve les trajets existants et explicite les informations absentes", () => {
    const travel: TravelDestination = {
      context_key: "default",
      destination_id: "destination-share",
      name: "Collège",
      destination_version: 1,
      active: true,
      included: true,
      filtered: true,
      max_seconds: 1800,
      duration_seconds: 900,
      best_mode: "transit",
      distance_m: null,
      partial: false,
      approximate: false,
      uncertainty_radius_m: null,
      threshold_passed: true,
      error: null,
      estimation: {
        provider: "prim",
        schedule_type: "base_schedule",
        requested_at: "2026-01-01T00:00:00.000Z",
        engine_version: "2.11.4",
        gtfs_version: "gtfs-fixture",
        osm_version: null,
        data_valid_from: null,
        data_valid_until: null,
      },
    };
    const withTravel = shareProperties(
      [{ ...sharedProperty(), travel: [travel] }],
      "https://taniere.test",
    );
    expect(withTravel).toContain("Collège");
    expect(withTravel).toContain("15 min");
    expect(withTravel).toContain("transports en commun");
    expect(withTravel).not.toContain("PRIM");
    expect(withTravel).not.toContain("2.11.4");
    expect(withTravel).not.toContain("gtfs-fixture");
    expect(withTravel).not.toContain("contexte");
    expect(withTravel).not.toContain("null");

    const missing = propertyFactory({
      numeric_id: 7,
      description: null,
      location: null,
      urls: [],
    });
    const text = shareProperties([missing], "https://taniere.test");
    expect(text).toContain("Description : non renseignée");
    expect(text).toContain(
      `Localisation : ${missing.address_label} — localisation précise à confirmer`,
    );
    expect(text).toContain("Annonces : aucune URL associée");
    expect(text).not.toContain("null");
  });

  it("conserve l’ordre des biens et génère un permalien pour chacun", () => {
    const first = sharedProperty();
    const second = propertyFactory({
      numeric_id: 43,
      address_label: "43 rue de l’Exemple, Paris",
    });
    const text = shareProperties([second, first], "https://taniere.test");

    expect(text.indexOf("- #43")).toBeLessThan(text.indexOf("- #42"));
    expect(text).toContain("https://taniere.test/?bien=43");
    expect(text).toContain("https://taniere.test/?bien=42");
  });

  it("ne change pas le contenu de l’export standard", () => {
    const property = sharedProperty();
    const standard = exportProperties([property]);
    expect(standard).toBe(`${formatPropertyBullet(property)}\n`);
    expect(standard).not.toContain("Appartement lumineux");
    expect(standard).not.toContain("https://listings.test/a");
    expect(standard).not.toContain("?bien=42");
  });
});

describe("permaliens de biens", () => {
  it("génère un permalien court depuis l’origine courante", () => {
    expect(propertyPermalink(42, "https://taniere.test")).toBe(
      "https://taniere.test/?bien=42",
    );
  });

  it("distingue absence, identifiant invalide, bien inconnu et bien trouvé", () => {
    const property = sharedProperty();
    expect(resolvePropertyPermalink("", [property])).toEqual({
      status: "none",
    });
    for (const search of [
      "?bien=",
      "?bien=0",
      "?bien=-1",
      "?bien=abc",
      "?bien=1.5",
      "?bien=9007199254740992",
    ]) {
      expect(resolvePropertyPermalink(search, [property])).toEqual({
        status: "invalid",
      });
    }
    expect(resolvePropertyPermalink("?bien=99", [property])).toEqual({
      status: "unknown",
      numericId: 99,
    });
    expect(resolvePropertyPermalink("?bien=42", [property])).toEqual({
      status: "found",
      numericId: 42,
      property,
    });
  });
});

describe("dialogue de partage et ouverture du permalien", () => {
  it("présente séparément le texte ciblé et le fichier standard", () => {
    vi.stubGlobal("navigator", {
      share: async () => undefined,
      clipboard: { writeText: async () => undefined },
    });
    const markup = renderToStaticMarkup(
      createElement(ExportDialog, {
        properties: [sharedProperty()],
        origin: "https://taniere.test",
        onClose: () => undefined,
      }),
    );

    expect(markup).toContain("Partage ciblé");
    expect(markup).toContain("Contenu du fichier standard biens.txt");
    expect(markup).toContain("https://taniere.test/?bien=42");
    expect(markup).toContain("partage-taniere.txt");
    expect(markup).toContain("Télécharger biens.txt");
    expect(markup).toContain("métadonnées personnalisées sont exclus");
  });

  it("utilise le texte ciblé pour copier/partager et le texte standard pour télécharger", async () => {
    const source = await readFile(
      new URL("../src/components/ExportDialog.tsx", import.meta.url),
      "utf8",
    );
    expect(source).toContain("navigator.clipboard.writeText(shareText)");
    expect(source).toContain('new File([shareText], "partage-taniere.txt"');
    expect(source).toContain("new Blob([fileText]");
    expect(source).not.toContain("navigator.clipboard.writeText(fileText)");
  });

  it("résout le permalien après chargement et mémorise son traitement", async () => {
    const source = await readFile(
      new URL("../src/App.tsx", import.meta.url),
      "utf8",
    );
    expect(source).toContain("resolvePropertyPermalink(");
    expect(source).toContain("window.location.search");
    expect(source).toContain("allPropertiesLoaded");
    expect(source).toContain("permalinkHandled.current");
    expect(source).toContain("void openProperty(");
  });
});
