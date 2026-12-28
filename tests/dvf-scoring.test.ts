import { describe, expect, it } from "vitest";
import {
  DVF_DEFAULT_SCORING_PROFILE,
  dvfScoringProfileSchema,
} from "../src/shared/dvf-comparables";
import {
  resolveDvfSubject,
  scoreDvfComparables,
} from "../src/worker/dvf-scoring";
import { dvfProperty, dvfRow, dvfRows, dvfSource } from "./dvf-fixtures";

const now = new Date("2026-12-28T12:00:00.000Z");

function profile() {
  return structuredClone(DVF_DEFAULT_SCORING_PROFILE);
}

describe("scoring des comparables DVF", () => {
  it("deduplique les multi-lots sans additionner les prix répétés", () => {
    const property = dvfProperty();
    const { subject } = resolveDvfSubject(property, profile());
    const result = scoreDvfComparables(
      subject,
      profile(),
      [dvfSource(dvfRows().slice(0, 2))],
      5,
      now,
    );
    expect(result.comparables).toHaveLength(1);
    expect(result.comparables[0]).toMatchObject({
      id_mutation: "mutation-a",
      price_eur: 700_000,
      price_observations_eur: [700_000],
      surface_m2: 70,
      surface_origin: "surface_reelle_bati",
      price_per_m2: 10_000,
      room_count: 3,
      lot_count: 2,
      approximate_distance: true,
    });
    expect(result.comparables[0]!.subscores).toHaveLength(6);
    expect(
      result.comparables[0]!.subscores.find((score) => score.key === "price"),
    ).toMatchObject({ weight: 0, normalized_weight: 0, points: 0 });
    expect(result.warnings.map((warning) => warning.code)).toEqual(
      expect.arrayContaining([
        "multi_lot_deduplicated",
        "insufficient_comparables",
        "approximate_parcel_distance",
      ]),
    );
  });

  it("classe les candidats, expose les poids normalisés et limite le résultat", () => {
    const property = dvfProperty();
    const { subject, warnings } = resolveDvfSubject(property, profile());
    const result = scoreDvfComparables(
      subject,
      profile(),
      [dvfSource()],
      5,
      now,
    );
    expect(warnings.map((warning) => warning.code)).toContain("rooms_derived");
    expect(result.comparables).toHaveLength(5);
    expect(result.comparables.map((comparable) => comparable.rank)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    expect(result.comparables[0]!.score).toBeGreaterThanOrEqual(
      result.comparables[1]!.score,
    );
    for (const comparable of result.comparables) {
      expect(
        comparable.subscores.reduce(
          (sum, score) => sum + score.normalized_weight,
          0,
        ),
      ).toBeCloseTo(100, 0);
      expect(comparable.score).toBeGreaterThan(0);
      expect(comparable.score).toBeLessThanOrEqual(100);
      expect(comparable.source_url).toContain("data.gouv.fr");
    }
    expect(result.confidence.factors.length).toBeGreaterThan(2);
  });

  it("avertit au lieu de compléter avec des lignes invalides ou sans surface", () => {
    const property = dvfProperty();
    const { subject } = resolveDvfSubject(property, profile());
    const rows = [
      dvfRow("missing-coordinates", { latitude: null, longitude: null }),
      dvfRow("missing-surface", {
        surface_reelle_bati: null,
        latitude: 48.851,
        longitude: 2.351,
      }),
      dvfRow("invalid-price", {
        valeur_fonciere: 0,
        latitude: 48.852,
        longitude: 2.352,
      }),
      dvfRow("invalid-date", {
        date_mutation: "2026-02-30",
        latitude: 48.853,
        longitude: 2.353,
      }),
      dvfRow("wrong-type", {
        code_type_local: 1,
        latitude: 48.854,
        longitude: 2.354,
      }),
    ];
    const result = scoreDvfComparables(
      subject,
      profile(),
      [dvfSource(rows)],
      5,
      now,
    );
    expect(result.comparables).toHaveLength(1);
    expect(result.comparables[0]).toMatchObject({
      id_mutation: "missing-surface",
      surface_m2: null,
      surface_origin: "unavailable",
      price_per_m2: null,
    });
    expect(
      result.comparables[0]!.subscores.find((score) => score.key === "surface"),
    ).toMatchObject({ score: 0 });
    expect(result.warnings.map((warning) => warning.code)).toEqual(
      expect.arrayContaining([
        "missing_coordinates",
        "invalid_price",
        "invalid_date",
        "incompatible_type",
        "surface_carrez_not_substituted",
        "insufficient_comparables",
      ]),
    );
  });

  it("valide les poids et peut activer le prix sans biais par défaut", () => {
    expect(() =>
      dvfScoringProfileSchema.parse({
        ...profile(),
        weights: { ...profile().weights, distance: 39 },
      }),
    ).toThrow(/100/);
    const withPrice = profile();
    withPrice.include_price = true;
    const property = dvfProperty();
    const { subject } = resolveDvfSubject(property, withPrice);
    const result = scoreDvfComparables(
      subject,
      withPrice,
      [dvfSource(dvfRows().slice(0, 2))],
      5,
      now,
    );
    expect(
      result.comparables[0]!.subscores.find((score) => score.key === "price"),
    ).toMatchObject({ weight: 10, normalized_weight: 10 });
    expect(result.comparables[0]!.score).toBeLessThanOrEqual(100);
  });
});
