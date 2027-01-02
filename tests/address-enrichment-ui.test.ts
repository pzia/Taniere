import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  LocationReviewCard,
  defaultReview,
} from "../src/components/LocationReviewCard";
import { PropertyPhotosPanel } from "../src/components/PropertyPhotosPanel";
import type {
  PropertyDetail,
  PropertyLocation,
  PropertyPhoto,
  PropertyUrl,
} from "../src/shared/types";
import { propertyFactory } from "./helpers";

const listing: PropertyUrl = {
  id: "11111111-1111-4111-8111-111111111111",
  property_id: "property-fixture",
  url: "https://listings.test/fixture",
  position: 0,
  created_at: "2026-01-01T00:00:00.000Z",
  last_verified_at: null,
  link_status: "unknown",
  availability: "unknown",
};

const photo: PropertyPhoto = {
  id: "22222222-2222-4222-8222-222222222222",
  property_id: "property-fixture",
  author: "user",
  url_id: listing.id,
  url: "https://images.test/facade.jpg",
  position: 0,
  caption: "Façade de la fixture",
  is_significant: false,
  created_at: "2026-01-01T00:00:00.000Z",
};

const proposal: PropertyLocation = {
  id: "33333333-3333-4333-8333-333333333333",
  property_id: "property-fixture",
  normalized_address: "12 rue de la Fixture, Paris",
  latitude: 48.85,
  longitude: 2.35,
  uncertainty_radius_m: 125,
  precision: "approximate",
  source: "agent_evidence",
  source_reference: null,
  reason: "Preuves explicitement associées",
  status: "proposed",
  reported_confidence: 0.42,
  validated_confidence: null,
  verified_by_user: false,
  author: "agent",
  created_at: "2026-01-01T00:00:00.000Z",
  reviewed_at: null,
  review_note: null,
  evidence: [
    {
      location_id: "33333333-3333-4333-8333-333333333333",
      type: "photo",
      reference: photo.id,
      detail: null,
      created_at: "2026-01-01T00:00:00.000Z",
    },
  ],
};

const property: PropertyDetail = {
  ...propertyFactory({
    id: "property-fixture",
    location: null,
    urls: [listing],
  }),
  locations: [proposal],
  photos: [photo],
  comments: [],
  listing_observations: [],
  merge_proposals: [],
};

describe("revue UI de l’enrichissement d’adresse", () => {
  it("affiche le score non validé, les libellés français, les preuves et trois actions", () => {
    const markup = renderToStaticMarkup(
      createElement(LocationReviewCard, {
        property,
        location: proposal,
        reviewState: defaultReview(proposal),
        busy: false,
        onUpdate: () => undefined,
        onReview: () => undefined,
      }),
    );
    expect(markup).toContain("Score déclaré, non validé");
    expect(markup).toContain("Proposée");
    expect(markup).toContain("Approximative");
    expect(markup).toContain("Agent");
    expect(markup).toContain("Preuves associées (1)");
    expect(markup).toContain("https://images.test/facade.jpg");
    expect(markup).toContain("Enregistrer la correction");
    expect(markup).toContain("Accepter cette adresse");
    expect(markup).toContain("Refuser cette adresse");
    expect(markup).not.toContain(">proposed<");
    expect(markup).not.toContain(">approximate<");
    expect(markup).not.toContain(">agent<");
  });

  it("rend l’ajout et la consultation de photos sans image distante implicite", () => {
    const markup = renderToStaticMarkup(
      createElement(PropertyPhotosPanel, {
        property,
        onChanged: () => undefined,
      }),
    );
    expect(markup).toContain("Associer cette photo");
    expect(markup).toContain("Texte alternatif");
    expect(markup).toContain("Façade de la fixture");
    expect(markup).toContain("https://images.test/facade.jpg");
    expect(markup).toContain("Détecter les photos de toutes les annonces (1)");
    expect(markup).toContain("après un clic explicite");
    expect(markup).not.toContain("<img");
  });
});
