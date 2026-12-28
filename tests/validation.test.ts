import { describe, expect, it } from "vitest";
import { exportProperties } from "../src/shared/export";
import { filterProperties } from "../src/shared/filters";
import {
  bedroomStateError,
  destinationNameKey,
  propertyCreateSchema,
  propertyUpdateSchema,
} from "../src/shared/validation";
import { filtersFactory, propertyFactory } from "./helpers";

const base = {
  status_code: "to_visit",
  address_label: "12 rue de Test, Paris",
  price_eur: 800_000,
  surface_m2: 65,
};

describe("chambres typées", () => {
  it("accepte unknown avec null et refuse une conversion en zéro", () => {
    const value = propertyCreateSchema.parse({
      ...base,
      bedrooms: null,
      bedrooms_status: "unknown",
    });
    expect(value.bedrooms).toBeNull();
    expect(() =>
      propertyCreateSchema.parse({
        ...base,
        bedrooms: 0,
        bedrooms_status: "unknown",
      }),
    ).toThrow();
    expect(bedroomStateError(0, "unknown")).toMatch(/jamais converti/);
  });

  it("exige un compte pour confirmed et approximate, mais pas pour disputed", () => {
    expect(() =>
      propertyCreateSchema.parse({
        ...base,
        bedrooms: null,
        bedrooms_status: "confirmed",
      }),
    ).toThrow();
    expect(() =>
      propertyCreateSchema.parse({
        ...base,
        bedrooms: null,
        bedrooms_status: "approximate",
      }),
    ).toThrow();
    expect(
      propertyCreateSchema.parse({
        ...base,
        bedrooms: null,
        bedrooms_status: "disputed",
      }).bedrooms,
    ).toBeNull();
    expect(
      propertyCreateSchema.parse({
        ...base,
        bedrooms: 0,
        bedrooms_status: "confirmed",
      }).bedrooms,
    ).toBe(0);
  });

  it("distingue chambres de service et pièces convertibles", () => {
    const value = propertyCreateSchema.parse({
      ...base,
      bedrooms: 1,
      bedrooms_status: "approximate",
      service_rooms: 1,
      convertible_rooms: 2,
    });
    expect(value).toMatchObject({
      bedrooms: 1,
      service_rooms: 1,
      convertible_rooms: 2,
    });
  });

  it("valide l’état fusionné lors d’une mise à jour partielle", () => {
    expect(() =>
      propertyUpdateSchema.parse({
        version: 1,
        bedrooms: null,
        bedrooms_status: "confirmed",
      }),
    ).toThrow();
    expect(
      propertyUpdateSchema.parse({ version: 1, bedrooms_status: "confirmed" })
        .bedrooms_status,
    ).toBe("confirmed");
  });
});

describe("critères métier", () => {
  it("filtre le salon, les chambres de service et les pièces convertibles sans assimiler null à zéro", () => {
    const properties = [
      propertyFactory({
        numeric_id: 1,
        living_room_m2: 26,
        service_rooms: 1,
        convertible_rooms: 0,
      }),
      propertyFactory({
        numeric_id: 2,
        living_room_m2: 24,
        service_rooms: 1,
        convertible_rooms: 0,
      }),
      propertyFactory({
        numeric_id: 3,
        living_room_m2: null,
        service_rooms: null,
        convertible_rooms: null,
      }),
    ];
    const result = filterProperties(
      properties,
      filtersFactory({
        min_living_room_m2: 25,
        min_service_rooms: 1,
        max_convertible_rooms: 0,
      }),
      [],
    );
    expect(result.map((property) => property.numeric_id)).toEqual([1]);
  });

  it("conserve les inconnus lorsqu’aucun filtre de chambres n’est actif", () => {
    const unknown = propertyFactory({
      bedrooms: null,
      bedrooms_status: "unknown",
    });
    expect(filterProperties([unknown], filtersFactory(), [])).toHaveLength(1);
    expect(
      filterProperties([unknown], filtersFactory({ min_bedrooms: 0 }), []),
    ).toHaveLength(0);
  });
});

describe("noms et export", () => {
  it("normalise les noms Unicode sans perdre les accents", () => {
    expect(destinationNameKey("  Collège de Paul ")).toBe(
      destinationNameKey("collège de paul"),
    );
    expect(destinationNameKey("Straße")).toBe("strasse");
    expect(destinationNameKey("Collège")).not.toBe(
      destinationNameKey("College"),
    );
  });

  it("exclut les notes et conserve l’ordre visible", () => {
    const property = propertyFactory({
      user_notes: "secret",
      agent_notes: "interne",
    });
    const text = exportProperties([property]);
    expect(text).toContain(`- #${property.numeric_id} :`);
    expect(text).not.toContain("secret");
    expect(text).not.toContain("interne");
  });
});
