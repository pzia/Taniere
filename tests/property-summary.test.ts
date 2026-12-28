import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  photoCreateSchema,
  photoSelectionSchema,
  propertyCreateSchema,
} from "../src/shared/validation";
import type { PropertyDetail } from "../src/shared/types";
import { handleApi } from "../src/worker/api";
import type { Env } from "../src/worker/env";
import { errorResponse } from "../src/worker/http";
import { Repository } from "../src/worker/repository";
import { createTestDatabase, filtersFactory, testEnv } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let repository: Repository;
let env: Env;

beforeEach(async () => {
  database = await createTestDatabase();
  repository = new Repository(database.db);
  env = testEnv(database.db);
});

afterEach(async () => {
  await database?.dispose();
});

async function createProperty(address: string): Promise<PropertyDetail> {
  return repository.createProperty(
    propertyCreateSchema.parse({
      status_code: "to_visit",
      address_label: address,
      price_eur: 700_000,
      surface_m2: 70,
      bedrooms: null,
      bedrooms_status: "unknown",
      description: "Une description complète pour la synthèse.",
    }),
    "user",
  );
}

async function addPhoto(
  property: PropertyDetail,
  url: string,
  caption: string,
) {
  return repository.addPhoto(
    property.id,
    photoCreateSchema.parse({
      version: property.version,
      url,
      caption,
      position: property.photos.length,
    }),
  );
}

describe("photo significative et synthèse", () => {
  it("hydrate la couverture dans le détail et les listes sans inventer de photo", async () => {
    let property = await createProperty("10 rue de la Synthèse, Paris");
    expect(property.cover_photo).toBeNull();
    property = await addPhoto(
      property,
      "https://images.test/summary-first.jpg",
      "Première photo",
    );
    property = await addPhoto(
      property,
      "https://images.test/summary-second.jpg",
      "Deuxième photo",
    );
    expect(property.photos.map((photo) => photo.is_significant)).toEqual([
      false,
      false,
    ]);

    const selected = await repository.selectPhoto(
      property.id,
      photoSelectionSchema.parse({
        photo_id: property.photos[1]!.id,
        version: property.version,
      }),
    );
    expect(selected.version).toBe(property.version + 1);
    expect(selected.cover_photo).toMatchObject({
      id: selected.photos[1]!.id,
      caption: "Deuxième photo",
      is_significant: true,
    });
    expect(selected.photos.map((photo) => photo.is_significant)).toEqual([
      false,
      true,
    ]);
    const listed = await repository.listProperties(
      filtersFactory({ candidates_only: false }),
    );
    expect(listed[0]?.cover_photo?.id).toBe(selected.photos[1]!.id);
    expect("photos" in listed[0]!).toBe(false);
  });

  it("remplace la sélection et conserve une version optimiste", async () => {
    let property = await createProperty("12 rue de la Synthèse, Paris");
    property = await addPhoto(
      property,
      "https://images.test/summary-third.jpg",
      "Troisième photo",
    );
    property = await addPhoto(
      property,
      "https://images.test/summary-fourth.jpg",
      "Quatrième photo",
    );
    const firstSelection = await repository.selectPhoto(property.id, {
      photo_id: property.photos[0]!.id,
      version: property.version,
    });
    const unchanged = await repository.selectPhoto(property.id, {
      photo_id: property.photos[0]!.id,
      version: firstSelection.version,
    });
    expect(unchanged.version).toBe(firstSelection.version);
    const replaced = await repository.selectPhoto(property.id, {
      photo_id: property.photos[1]!.id,
      version: firstSelection.version,
    });
    expect(replaced.cover_photo?.id).toBe(property.photos[1]!.id);
    expect(replaced.photos.map((photo) => photo.is_significant)).toEqual([
      false,
      true,
    ]);
    await expect(
      repository.selectPhoto(property.id, {
        photo_id: property.photos[0]!.id,
        version: firstSelection.version,
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("refuse une photo étrangère sans modifier le bien", async () => {
    let property = await createProperty("14 rue de la Synthèse, Paris");
    let other = await createProperty("16 rue de la Synthèse, Paris");
    property = await addPhoto(
      property,
      "https://images.test/summary-own.jpg",
      "Photo du bien",
    );
    other = await addPhoto(
      other,
      "https://images.test/summary-other.jpg",
      "Photo étrangère",
    );
    await expect(
      repository.selectPhoto(property.id, {
        photo_id: other.photos[0]!.id,
        version: property.version,
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect((await repository.getProperty(property.id)).version).toBe(
      property.version,
    );
    expect((await repository.getProperty(property.id)).cover_photo).toBeNull();
  });

  it("protège la route utilisateur par session, origine et CSRF", async () => {
    let property = await createProperty("18 rue de la Synthèse, Paris");
    property = await addPhoto(
      property,
      "https://images.test/summary-api.jpg",
      "Photo API",
    );
    const password = "mot-de-passe-test";
    const setup = await handleApi(
      new Request("https://taniere.test/api/auth/setup", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Origin: "https://taniere.test",
        },
        body: JSON.stringify({ password, confirmPassword: password }),
      }),
      env,
      repository,
    );
    expect(setup.status).toBe(201);
    const { csrfToken } = (await setup.json()) as { csrfToken: string };
    const cookie = setup.headers
      .getSetCookie()
      .map((value) => value.split(";")[0])
      .join("; ");
    const request = (withCsrf: boolean) =>
      new Request(
        `https://taniere.test/api/properties/${property.id}/photo-selection`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Origin: "https://taniere.test",
            Cookie: cookie,
            ...(withCsrf ? { "X-CSRF-Token": csrfToken } : {}),
          },
          body: JSON.stringify({
            photo_id: property.photos[0]!.id,
            version: property.version,
          }),
        },
      );
    const refused = await handleApi(request(false), env, repository).catch(
      (error: unknown) => errorResponse(error),
    );
    expect(refused.status).toBe(403);
    const accepted = await handleApi(request(true), env, repository);
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toMatchObject({
      property: {
        cover_photo: { id: property.photos[0]!.id, is_significant: true },
      },
    });
  });

  it("valide strictement la commande de sélection", () => {
    expect(() =>
      photoSelectionSchema.parse({
        photo_id: crypto.randomUUID(),
        version: 1,
        is_significant: true,
      }),
    ).toThrow();
    expect(() =>
      photoSelectionSchema.parse({ photo_id: "photo", version: 1 }),
    ).toThrow();
  });
});
