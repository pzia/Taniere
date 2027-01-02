import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CoverPhoto, coverPhotoState } from "../src/components/CoverPhoto";
import { PropertyCard } from "../src/components/PropertyCard";
import { PropertyEditor } from "../src/components/PropertyEditor";
import {
  MapKeyboardList,
  MapLegend,
  PropertyMapSummary,
} from "../src/components/PropertyMapSummary";
import { StatusForm } from "../src/components/SettingsPanel";
import { StatusBadge } from "../src/components/StatusBadge";
import {
  ACCESSIBLE_TEXT_CONTRAST,
  accessibleStatusColor,
  contrastRatio,
} from "../src/shared/colors";
import type {
  PropertyDetail,
  PropertyPhoto,
  Status,
} from "../src/shared/types";
import { propertyFactory } from "./helpers";

const statuses: Status[] = [
  {
    code: "to_visit",
    label: "À visiter",
    color: "#177245",
    sort_order: 1,
    is_candidate: true,
    active: true,
  },
  {
    code: "visited",
    label: "Visité",
    color: "#315f9b",
    sort_order: 2,
    is_candidate: false,
    active: true,
  },
];

const photo: PropertyPhoto = {
  id: "42222222-2222-4222-8222-222222222222",
  property_id: "property-summary-ui",
  author: "user",
  url_id: null,
  url: "https://images.test/summary-cover.jpg",
  position: 0,
  caption: "Façade <script>alert('photo')</script>",
  is_significant: true,
  created_at: "2026-01-01T00:00:00.000Z",
};

function propertyDetail(
  overrides: Partial<PropertyDetail> = {},
): PropertyDetail {
  return {
    ...propertyFactory({
      id: "property-summary-ui",
      numeric_id: 42,
      address_label: "10 rue du Résumé, Paris",
      description: "Description arbitrée suffisamment claire.",
      user_notes: "NOTE_UTILISATEUR_PRIVEE",
      agent_notes: "NOTE_AGENT_PRIVEE",
      cover_photo: photo,
      ...overrides,
    }),
    locations: [],
    photos: [photo],
    comments: [
      {
        id: "52222222-2222-4222-8222-222222222222",
        property_id: "property-summary-ui",
        body: "COMMENTAIRE_PRIVE",
        origin: "user",
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ],
    listing_observations: [],
    merge_proposals: [],
  };
}

describe("synthèse et résumé de marqueur", () => {
  it("ouvre directement Synthèse avec photo, statut et notes utilisateur", () => {
    const property = propertyDetail();
    const markup = renderToStaticMarkup(
      createElement(PropertyEditor, {
        property,
        statuses,
        definitions: [],
        onChanged: () => undefined,
        onClose: () => undefined,
      }),
    );
    expect(markup).toMatch(
      /-summary-tab" type="button" role="tab" aria-selected="true"/,
    );
    expect(markup).toContain("Synthèse du bien");
    expect(markup).toContain("Description arbitrée suffisamment claire.");
    expect(markup).toContain("NOTE_UTILISATEUR_PRIVEE");
    expect(markup).toContain("Enregistrer le statut");
    expect(markup).toContain("Enregistrer les notes");
    expect(markup).toContain("Photos (1)");
    expect(markup).toContain("onglet « Photos »");
    expect(markup).not.toContain("Définir la photo significative");
    expect(markup).toContain('loading="lazy"');
    expect(markup).toContain('referrerPolicy="no-referrer"');
    expect(markup).not.toContain("Métadonnées typées");
  });

  it("distingue une photo agent approuvée d’un apport utilisateur", () => {
    const agentPhoto = { ...photo, author: "agent" as const };
    const property = propertyDetail({ cover_photo: agentPhoto });
    property.photos = [agentPhoto];
    const markup = renderToStaticMarkup(
      createElement(PropertyEditor, {
        property,
        statuses,
        definitions: [],
        onChanged: () => undefined,
        onClose: () => undefined,
      }),
    );
    expect(markup).toContain("apport agent approuvé");
    expect(markup).not.toContain("apport utilisateur explicite");
    const mapMarkup = renderToStaticMarkup(
      createElement(PropertyMapSummary, {
        property,
        onOpen: () => undefined,
      }),
    );
    expect(mapMarkup).toContain("Source de la photo : apport agent approuvé");
  });

  it("échappe les données non sûres et n’expose aucune note ou commentaire", () => {
    const property = propertyDetail({
      address_label: "Adresse <script>alert('adresse')</script>",
      description: "Description <img src=x onerror=alert(1)>",
    });
    const markup = renderToStaticMarkup(
      createElement(PropertyMapSummary, {
        property,
        onOpen: () => undefined,
      }),
    );
    expect(markup).toContain("&lt;script&gt;");
    expect(markup).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(markup).not.toContain("<script>alert");
    expect(markup).not.toContain("<img src=x");
    expect(markup).not.toContain("NOTE_UTILISATEUR_PRIVEE");
    expect(markup).not.toContain("NOTE_AGENT_PRIVEE");
    expect(markup).not.toContain("COMMENTAIRE_PRIVE");
    expect(markup).toContain("Ouvrir et modifier");
  });

  it("présente les valeurs inconnues et les replis sans les convertir en zéro", () => {
    const property = propertyDetail({
      bedrooms: null,
      bedrooms_status: "unknown",
      description: null,
      cover_photo: null,
      travel: [],
      location: null,
    });
    const markup = renderToStaticMarkup(
      createElement(PropertyMapSummary, {
        property,
        onOpen: () => undefined,
      }),
    );
    expect(markup).toContain("Chambres inconnues");
    expect(markup).toContain("Description non renseignée");
    expect(markup).toContain("Aucune photo significative");
    expect(markup).toContain("Temps de trajet indisponibles.");
    expect(markup).not.toContain("0 chambre");
  });

  it("compacte la prévisualisation mobile et revient à la carte sans perdre le contexte", async () => {
    const property = propertyDetail();
    const markup = renderToStaticMarkup(
      createElement(PropertyMapSummary, {
        property,
        onOpen: () => undefined,
      }),
    );
    expect(markup).toContain("map-summary-primary");
    expect(markup).toContain("map-summary-secondary");
    expect(markup).toContain("map-summary-open-full");
    expect(markup).toContain("map-summary-open-compact");
    expect(markup).toContain("Ouvrir et modifier");
    expect(markup).toContain("Voir la fiche");
    expect(markup).not.toContain("NOTE_UTILISATEUR_PRIVEE");
    expect(markup).not.toContain("NOTE_AGENT_PRIVEE");
    expect(markup).not.toContain("COMMENTAIRE_PRIVE");

    const editor = renderToStaticMarkup(
      createElement(PropertyEditor, {
        property,
        statuses,
        definitions: [],
        onChanged: () => undefined,
        onClose: () => undefined,
        returnToMap: true,
      }),
    );
    expect(editor).toContain("map-editor-header");
    expect(editor).toContain("← Retour à la carte");
    expect(editor).toContain('aria-label="Retour à la carte"');

    const [css, app, map] = await Promise.all([
      readFile(new URL("../src/styles.css", import.meta.url), "utf8"),
      readFile(new URL("../src/App.tsx", import.meta.url), "utf8"),
      readFile(
        new URL("../src/components/PropertyMap.tsx", import.meta.url),
        "utf8",
      ),
    ]);
    expect(css).toMatch(
      /\.map-summary-secondary,\s*\.map-summary-open-full\s*\{[^}]*display: none/s,
    );
    expect(css).toMatch(
      /\.leaflet-popup-content-wrapper\s*\{[^}]*max-height: 45dvh/s,
    );
    expect(css).toContain("-webkit-line-clamp: 2");
    expect(css).toMatch(/\.modal\.property-editor\s*\{[^}]*height: 96dvh/s);
    expect(app).toContain("const openMapProperty = useCallback");
    expect(app).toContain("onOpen={openMapProperty}");
    expect(app).toContain("returnToMap={returnToMap}");
    expect(map).toContain("autoPan: false");
    expect(map).toContain("element.dataset.propertyId = property.id");
  });

  it("prévoit un repli pour URL invalide ou échec de chargement", () => {
    const invalid = { ...photo, url: "javascript:alert(1)" };
    expect(coverPhotoState(null, null)).toBe("missing");
    expect(coverPhotoState(invalid, null)).toBe("unavailable");
    expect(coverPhotoState(photo, photo.url)).toBe("unavailable");
    expect(coverPhotoState(photo, null)).toBe("ready");
    const markup = renderToStaticMarkup(
      createElement(CoverPhoto, { photo: invalid }),
    );
    expect(markup).toContain("Photo indisponible");
    expect(markup).not.toContain("<img");
    expect(markup).not.toContain("javascript:");
  });
});

describe("statuts accessibles et interactions carte", () => {
  it("associe toujours un libellé à la pastille et assombrit le titre si nécessaire", () => {
    const color = accessibleStatusColor("#ffff00");
    expect(contrastRatio(color, "#ffffff")).toBeGreaterThanOrEqual(
      ACCESSIBLE_TEXT_CONTRAST,
    );
    const badge = renderToStaticMarkup(
      createElement(StatusBadge, { label: "À visiter", color: "#ffff00" }),
    );
    expect(badge).toContain("status-dot");
    expect(badge).toContain('aria-hidden="true"');
    expect(badge).toContain("À visiter");
    const card = renderToStaticMarkup(
      createElement(PropertyCard, {
        property: propertyFactory({ status_color: "#ffff00" }),
        selected: false,
        onSelect: () => undefined,
        onOpen: () => undefined,
      }),
    );
    expect(card).toContain(`color:${color}`);
    expect(card).toContain("property-title-button");
    expect(card).toContain("À visiter");
  });

  it("signale les doublons et le contraste insuffisant dans la configuration", () => {
    const custom = statuses.map((status) => ({
      ...status,
      color: "#ffff00",
    }));
    const markup = renderToStaticMarkup(
      createElement(StatusForm, {
        status: custom[0],
        statuses: custom,
        onChanged: () => undefined,
      }),
    );
    expect(markup).toContain("Couleur dupliquée avec");
    expect(markup).toContain("Visité");
    expect(markup).toContain("Contraste du titre");
    expect(markup).toContain("Utiliser la variante accessible");
    expect(markup).toContain("Aperçu accessible");
  });

  it("fournit une légende textuelle et une alternative clavier", () => {
    const property = propertyFactory({
      id: "property-keyboard",
      location: {
        id: "62222222-2222-4222-8222-222222222222",
        property_id: "property-keyboard",
        normalized_address: "10 rue du Clavier, Paris",
        latitude: 48.85,
        longitude: 2.35,
        uncertainty_radius_m: 100,
        precision: "manual",
        source: "user",
        source_reference: null,
        reason: "Fixture clavier",
        status: "current",
        reported_confidence: null,
        validated_confidence: null,
        verified_by_user: true,
        author: "user",
        created_at: "2026-01-01T00:00:00.000Z",
        reviewed_at: null,
        review_note: null,
        evidence: [],
      },
    });
    const legend = renderToStaticMarkup(createElement(MapLegend, { statuses }));
    const keyboard = renderToStaticMarkup(
      createElement(MapKeyboardList, {
        properties: [property],
        selectedId: property.id,
        onSelect: () => undefined,
      }),
    );
    expect(legend).toContain("Légende de la carte");
    expect(legend).toContain("zone d’incertitude");
    expect(legend).toContain("toujours affichés en texte");
    expect(keyboard).toContain("Accès clavier aux résumés");
    expect(keyboard).toContain('aria-pressed="true"');
  });

  it("conserve des cibles de 44 px et des popups sans déplacement automatique", async () => {
    const [css, source] = await Promise.all([
      readFile(new URL("../src/styles.css", import.meta.url), "utf8"),
      readFile(
        new URL("../src/components/PropertyMap.tsx", import.meta.url),
        "utf8",
      ),
    ]);
    expect(css).toMatch(/\.property-marker\s*\{[^}]*width: 44px/s);
    expect(css).toMatch(/\.property-marker\s*\{[^}]*height: 44px/s);
    expect(css).toMatch(/\.leaflet-control-zoom a\s*\{[^}]*width: 44px/s);
    expect(source).toContain("autoPan: false");
    expect(source).toContain("iconSize: [44, 44]");
    expect(source).toContain('event.key !== "Enter" && event.key !== " "');
  });
});
