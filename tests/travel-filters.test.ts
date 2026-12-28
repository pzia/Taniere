import { describe, expect, it } from "vitest";
import { filterProperties } from "../src/shared/filters";
import { exportProperties } from "../src/shared/export";
import type {
  Destination,
  Property,
  TravelDestination,
} from "../src/shared/types";
import { filtersFactory, propertyFactory } from "./helpers";

function destination(id: string, name: string): Destination {
  return {
    id,
    name,
    name_key: name.toLowerCase(),
    address_label: `${name} adresse`,
    latitude: 48.85,
    longitude: 2.35,
    active: true,
    version: 1,
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

function travel(
  destinationId: string,
  duration: number | null,
  partial = false,
  context = "default",
): TravelDestination {
  return {
    context_key: context,
    destination_id: destinationId,
    name: "",
    destination_version: 1,
    active: true,
    included: false,
    filtered: false,
    max_seconds: null,
    duration_seconds: duration,
    best_mode: duration === null ? null : "transit",
    distance_m: null,
    partial,
    approximate: true,
    uncertainty_radius_m: 300,
    threshold_passed: null,
    error: null,
  };
}

const college = destination(
  "11111111-1111-4111-8111-111111111111",
  "Collège de Paul",
);
const work = destination(
  "22222222-2222-4222-8222-222222222222",
  "Travail papa",
);

function propertyWithTravel(): Property {
  return propertyFactory({
    location: {
      id: "location-1",
      property_id: "property-1",
      normalized_address: "Paris",
      latitude: 48.85,
      longitude: 2.35,
      uncertainty_radius_m: 300,
      precision: "approximate",
      source: "agent",
      source_reference: null,
      reason: "Test",
      status: "current",
      reported_confidence: 0.8,
      validated_confidence: null,
      verified_by_user: false,
      author: "agent",
      created_at: "2026-01-01T00:00:00.000Z",
      reviewed_at: null,
      review_note: null,
      evidence: [],
    },
    travel: [travel(college.id, 22 * 60), travel(work.id, 40 * 60, true)],
  });
}

describe("filtre de trajets multi-destinations", () => {
  it("applique la conjonction avec des seuils différents et conserve le mode partiel", () => {
    const filters = filtersFactory({
      destination_limits: [
        { destination_id: college.id, max_seconds: 30 * 60 },
        { destination_id: work.id, max_seconds: 45 * 60 },
      ],
    });
    const result = filterProperties([propertyWithTravel()], filters, [
      college,
      work,
    ]);
    expect(result).toHaveLength(1);
    expect(
      result[0]!.travel.find((item) => item.destination_id === work.id),
    ).toMatchObject({ partial: true, threshold_passed: true, filtered: true });
    expect(
      result[0]!.travel.find((item) => item.destination_id === work.id)
        ?.approximate,
    ).toBe(true);
  });

  it("refuse si un seuil propre à une destination n’est pas respecté", () => {
    const filters = filtersFactory({
      destination_limits: [
        { destination_id: college.id, max_seconds: 30 * 60 },
        { destination_id: work.id, max_seconds: 35 * 60 },
      ],
    });
    expect(
      filterProperties([propertyWithTravel()], filters, [college, work]),
    ).toHaveLength(0);
  });

  it("refuse une égalité exacte avec le seuil", () => {
    const property = propertyWithTravel();
    property.travel = [travel(college.id, 30 * 60), travel(work.id, 40 * 60)];
    const filters = filtersFactory({
      destination_limits: [
        { destination_id: college.id, max_seconds: 30 * 60 },
        { destination_id: work.id, max_seconds: 45 * 60 },
      ],
    });
    expect(filterProperties([property], filters, [college, work])).toHaveLength(
      0,
    );
  });

  it("refuse un temps manquant pour une destination incluse", () => {
    const property = propertyWithTravel();
    property.travel = [travel(college.id, 22 * 60), travel(work.id, null)];
    const filters = filtersFactory({
      destination_limits: [{ destination_id: work.id, max_seconds: 45 * 60 }],
    });
    expect(filterProperties([property], filters, [college, work])).toHaveLength(
      0,
    );
  });

  it("ignore une destination non incluse mais l’affiche non filtrée", () => {
    const filters = filtersFactory({
      destination_limits: [
        { destination_id: college.id, max_seconds: 30 * 60 },
      ],
    });
    const result = filterProperties([propertyWithTravel()], filters, [
      college,
      work,
    ]);
    expect(result).toHaveLength(1);
    expect(
      result[0]!.travel.find((item) => item.destination_id === work.id),
    ).toMatchObject({ filtered: false, included: false });
  });

  it("désactive le filtre avec une liste vide, même sans localisation", () => {
    const property = propertyFactory({ location: null, travel: [] });
    expect(
      filterProperties([property], filtersFactory({ destination_limits: [] }), [
        college,
        work,
      ]),
    ).toHaveLength(1);
  });

  it("ne réutilise pas un agrégat d’un autre contexte", () => {
    const property = propertyWithTravel();
    property.travel = [travel(college.id, 22 * 60, false, "evening")];
    const filters = filtersFactory({
      destination_limits: [
        { destination_id: college.id, max_seconds: 30 * 60 },
      ],
    });
    expect(filterProperties([property], filters, [college])).toHaveLength(0);
  });

  it("refuse une destination inconnue", () => {
    const filters = filtersFactory({
      destination_limits: [{ destination_id: work.id, max_seconds: 30 * 60 }],
    });
    expect(() =>
      filterProperties([propertyWithTravel()], filters, [college]),
    ).toThrow(/inconnue/);
  });
});

describe("export des valeurs incertaines", () => {
  it("n’écrit jamais null ou zéro pour une chambre inconnue", () => {
    const text = exportProperties([
      propertyFactory({ bedrooms: null, bedrooms_status: "unknown" }),
    ]);
    expect(text).toContain("chambres inconnues");
    expect(text).not.toContain("null");
    expect(text).not.toContain("0 ch.");
  });
});
