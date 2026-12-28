import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProposalCard } from "../src/components/BusinessActionsPanel";
import {
  ExportDialog,
  detectExportCapabilities,
} from "../src/components/ExportDialog";
import { ListingPanel } from "../src/components/ListingPanel";
import { MergePanel } from "../src/components/MergePanel";
import { PropertyCard } from "../src/components/PropertyCard";
import {
  availabilityStatusLabels,
  businessActionStatusLabel,
  linkStatusLabels,
  metadataTypeLabels,
  travelJobStatusLabels,
} from "../src/shared/labels";
import {
  pricePerSquareMeter,
  travelSummary,
} from "../src/shared/property-summary";
import type {
  PropertyDetail,
  PropertyUrl,
  TravelDestination,
} from "../src/shared/types";
import { propertyFactory } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

const listing: PropertyUrl = {
  id: "11111111-1111-4111-8111-111111111111",
  property_id: "property-labels",
  url: "https://listings.test/expired",
  position: 0,
  created_at: "2026-01-01T00:00:00.000Z",
  last_verified_at: null,
  link_status: "expired",
  availability: "unavailable",
};

function detail(overrides: Partial<PropertyDetail> = {}): PropertyDetail {
  return {
    ...propertyFactory({
      id: "property-labels",
      urls: [listing],
      ...overrides,
    }),
    locations: [],
    photos: [],
    comments: [],
    listing_observations: [],
    merge_proposals: [],
  };
}

function travel(overrides: Partial<TravelDestination> = {}): TravelDestination {
  return {
    context_key: "default",
    destination_id: "destination-1",
    name: "Collège",
    destination_version: 1,
    active: true,
    included: true,
    filtered: true,
    max_seconds: 1800,
    duration_seconds: 1800,
    best_mode: "transit",
    distance_m: null,
    partial: false,
    approximate: false,
    uncertainty_radius_m: null,
    threshold_passed: false,
    error: null,
    ...overrides,
  };
}

describe("hiérarchie des cartes de biens", () => {
  it("garde les informations primaires et l’action avant les détails repliables", () => {
    const property = propertyFactory({
      price_eur: 850_000,
      surface_m2: 75,
      bedrooms: null,
      bedrooms_status: "unknown",
      living_room_m2: null,
      location: null,
      travel: [],
      urls: [],
    });
    const markup = renderToStaticMarkup(
      createElement(PropertyCard, {
        property,
        selected: false,
        onSelect: () => undefined,
        onOpen: () => undefined,
      }),
    );
    expect(pricePerSquareMeter(property)).toContain("€/m²");
    expect(markup).toContain("€/m²");
    expect(markup).toContain("Chambres inconnues");
    expect(markup).toContain("surface inconnue");
    expect(markup).toContain("Localisation à préciser");
    expect(markup).not.toContain("0 chambre");
    expect(markup.indexOf("Ouvrir et modifier")).toBeLessThan(
      markup.indexOf("Détails, localisation et annonces"),
    );
    expect(markup).toContain(
      '<details class="technical-details property-secondary-details">',
    );
  });

  it("conserve le caractère strict des seuils et distingue un temps indisponible", () => {
    expect(travelSummary(travel())).toContain(
      "seuil strict < 30 min : non respecté",
    );
    expect(travelSummary(travel({ threshold_passed: true }))).toContain(
      "seuil strict < 30 min : respecté",
    );
    const unavailable = travelSummary(
      travel({ duration_seconds: null, threshold_passed: null }),
    );
    expect(unavailable).toContain("Temps indisponible");
    expect(unavailable).toContain("non évaluable");
    expect(unavailable).not.toContain("non respecté");
    expect(
      travelSummary(travel({ duration_seconds: 1200, threshold_passed: null })),
    ).toContain("non évaluable");
    expect(
      travelSummary(travel({ approximate: true, uncertainty_radius_m: null })),
    ).toContain("incertitude à préciser");
  });

  it("laisse les alertes de lien visibles et traduit leur suivi", () => {
    const markup = renderToStaticMarkup(
      createElement(PropertyCard, {
        property: propertyFactory({ urls: [listing] }),
        selected: false,
        onSelect: () => undefined,
        onOpen: () => undefined,
      }),
    );
    expect(markup).toContain("1 lien(s) expiré, cassé ou indisponible(s)");
    expect(markup).toContain("Expiré");
    expect(markup).toContain("Indisponible");
    expect(markup).toContain("jamais vérifié");
    expect(markup).not.toContain(">expired<");
    expect(markup).not.toContain(">unavailable<");
  });
});

describe("action export adaptée au navigateur", () => {
  it("détecte les capacités sans présumer des API absentes", () => {
    expect(detectExportCapabilities(undefined)).toEqual({
      share: false,
      shareFiles: false,
      clipboard: false,
    });
    expect(
      detectExportCapabilities({
        clipboard: { writeText: async () => undefined },
      } as unknown as Navigator),
    ).toEqual({ share: false, shareFiles: false, clipboard: true });
    expect(
      detectExportCapabilities({
        share: async () => undefined,
      } as unknown as Navigator),
    ).toEqual({ share: true, shareFiles: false, clipboard: false });
  });

  it("utilise canShare sans faire du partage de fichier une obligation", () => {
    vi.stubGlobal("File", class {});
    expect(
      detectExportCapabilities({
        share: async () => undefined,
        canShare: () => true,
      } as unknown as Navigator),
    ).toEqual({ share: true, shareFiles: true, clipboard: false });
    expect(
      detectExportCapabilities({
        share: async () => undefined,
        canShare: () => {
          throw new Error("capacité invalide");
        },
      } as unknown as Navigator),
    ).toEqual({ share: true, shareFiles: false, clipboard: false });
  });

  it("ne rend pas le partage primaire lorsqu’il est absent", () => {
    vi.stubGlobal("navigator", {});
    const markup = renderToStaticMarkup(
      createElement(ExportDialog, { properties: [], onClose: () => undefined }),
    );
    expect(markup).not.toContain(">Envoyer vers…</button>");
    expect(markup).toContain("Copier");
    expect(markup).toMatch(
      /<button type="button" class="primary"[^>]*>Télécharger biens.txt<\/button>/,
    );
    expect(markup).toContain("Les adresses seront visibles");
    expect(markup).toContain("métadonnées personnalisées sont exclus");
    expect(markup).toContain("fichier standard");
  });

  it("privilégie la copie si elle est disponible sans partage", () => {
    vi.stubGlobal("navigator", {
      clipboard: { writeText: async () => undefined },
    });
    const markup = renderToStaticMarkup(
      createElement(ExportDialog, { properties: [], onClose: () => undefined }),
    );
    expect(markup).not.toContain(">Envoyer vers…</button>");
    expect(markup).toMatch(
      /<button type="button" class="primary"[^>]*>Copier<\/button>/,
    );
  });

  it("conserve le partage natif comme action primaire lorsqu’il est disponible", () => {
    vi.stubGlobal("navigator", { share: async () => undefined });
    const markup = renderToStaticMarkup(
      createElement(ExportDialog, { properties: [], onClose: () => undefined }),
    );
    expect(markup).toMatch(
      /<button type="button" class="primary"[^>]*>Envoyer vers…<\/button>/,
    );
  });
});

describe("libellés utilisateur centralisés", () => {
  it("traduit le suivi des annonces sans changer les valeurs du formulaire", () => {
    const markup = renderToStaticMarkup(
      createElement(ListingPanel, {
        property: detail(),
        onChanged: () => undefined,
      }),
    );
    expect(markup).toContain("Expiré");
    expect(markup).toContain("Indisponible");
    expect(markup).toContain('value="expired"');
    expect(markup).toContain('value="unavailable"');
    const emptyMarkup = renderToStaticMarkup(
      createElement(ListingPanel, {
        property: detail({ urls: [] }),
        onChanged: () => undefined,
      }),
    );
    expect(emptyMarkup).toContain("détails techniques");
    expect(markup).not.toContain(">expired</strong>");
    expect(markup).not.toContain(">unavailable</strong>");
  });

  it("traduit les statuts de chambres et les auteurs dans l’historique", () => {
    const property = detail();
    property.listing_observations = [
      {
        id: "observation-labels",
        property_id: property.id,
        url_id: listing.id,
        url: listing.url,
        observed_at: "2026-12-28T12:00:00.000Z",
        price_eur: 750_000,
        surface_m2: 68,
        bedrooms: null,
        bedrooms_status: "unknown",
        service_rooms: null,
        convertible_rooms: null,
        living_room_m2: null,
        source: "annonce",
        source_reference: null,
        confidence: null,
        author: "agent",
        created_at: "2026-12-28T12:00:00.000Z",
      },
    ];
    const markup = renderToStaticMarkup(
      createElement(ListingPanel, {
        property,
        onChanged: () => undefined,
      }),
    );
    expect(markup).toContain("Inconnu");
    expect(markup).toContain("Auteur : Agent");
    expect(markup).not.toContain("(unknown)");
    expect(markup).not.toContain("Auteur : agent");
  });

  it("traduit les propositions de fusion et leurs auteurs", () => {
    const property = detail();
    property.merge_proposals = [
      {
        id: "proposal-1",
        source_property_id: property.id,
        target_property_id: "target-1",
        reason: "Mêmes photos et adresse",
        status: "proposed",
        proposed_by: "user",
        created_at: "2026-01-01T00:00:00.000Z",
        reviewed_at: null,
        review_note: null,
      },
    ];
    const markup = renderToStaticMarkup(
      createElement(MergePanel, { property, onChanged: () => undefined }),
    );
    expect(markup).toContain("Proposée");
    expect(markup).toContain("Utilisateur");
    expect(markup).not.toContain(">proposed<");
    expect(markup).not.toContain(">user<");
    expect(markup).not.toContain("(version 1)");
    expect(markup).not.toContain("property-labels");
    expect(markup).not.toContain("target-1");
  });

  it("rélegue les clés d’action dans les informations techniques", () => {
    const markup = renderToStaticMarkup(
      createElement(ProposalCard, {
        actionName: "Action lisible",
        proposal: {
          id: "proposal-action",
          action_key: "property.add_comment",
          action_version: 1,
          parameters: { body: "Commentaire" },
          justification: "Justification lisible",
          evidence: [],
          target_versions: [],
          status: "proposed",
          version: 1,
          proposed_by: "agent",
          created_at: "2026-12-28T12:00:00.000Z",
          updated_at: "2026-12-28T12:00:00.000Z",
          reviewed_by: null,
          reviewed_at: null,
          review_note: null,
          idempotency_key: "proposal-action-0001",
          execution_result: null,
          error_message: null,
        },
        onChanged: async () => undefined,
      }),
    );
    expect(markup).toContain("<h4>Action lisible</h4>");
    expect(markup).not.toContain("<h4>property.add_comment</h4>");
    expect(markup).toContain("Clé de l’action property.add_comment");
    expect(markup).toContain("Informations techniques");
  });

  it("couvre les autres énumérations visibles", () => {
    expect(linkStatusLabels.unknown).toBe("Non vérifié");
    expect(availabilityStatusLabels.unknown).toBe("Disponibilité inconnue");
    expect(travelJobStatusLabels.running).toBe("En cours");
    expect(businessActionStatusLabel("integration_required")).toBe(
      "Intégration requise",
    );
    expect(businessActionStatusLabel("catalog_created")).toBe("Action créée");
    expect(businessActionStatusLabel("catalog_updated")).toBe(
      "Action modifiée",
    );
    expect(metadataTypeLabels.enum).toBe("Liste de valeurs");
  });

  it("ne laisse plus de notification principale mentionner D1", async () => {
    const sources = await Promise.all(
      [
        "App.tsx",
        "components/FilterBar.tsx",
        "components/BusinessActionsPanel.tsx",
      ].map((path) =>
        readFile(new URL(`../src/${path}`, import.meta.url), "utf8"),
      ),
    );
    for (const source of sources) expect(source).not.toContain("dans D1");
    expect(sources[1]).not.toContain("Salon min (25,01");
    expect(sources[1]).toContain("Minimum inclus");
  });
});
