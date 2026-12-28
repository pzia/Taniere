import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DefinitionsSection,
  DestinationsSection,
  StatusesSection,
  StatusForm,
} from "../src/components/SettingsPanel";
import type {
  Destination,
  MetadataDefinition,
  Status,
} from "../src/shared/types";
import {
  destinationInputSchema,
  destinationUpdateSchema,
  metadataDefinitionSchema,
  statusInputSchema,
} from "../src/shared/validation";
import { Repository } from "../src/worker/repository";
import { createTestDatabase } from "./helpers";

const destination: Destination = {
  id: "destination-summary",
  name: "Collège",
  name_key: "college",
  address_label: "1 rue du Collège, Paris",
  latitude: 48.85,
  longitude: 2.35,
  active: true,
  version: 3,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const status: Status = {
  code: "to_visit",
  label: "À visiter",
  color: "#177245",
  sort_order: 2,
  is_candidate: true,
  active: true,
};

const definition: MetadataDefinition = {
  key: "storage.cellar",
  value_type: "boolean",
  unit: null,
  filterable: true,
  state: "active",
  enum_values: null,
  author: "user",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

describe("listes de configuration à édition à la demande", () => {
  it("résume les destinations sans ouvrir aucun formulaire", () => {
    const markup = renderToStaticMarkup(
      createElement(DestinationsSection, {
        destinations: [destination],
        onChanged: () => undefined,
      }),
    );
    expect(markup).not.toContain("<form");
    expect(markup).toContain("Nouvelle destination");
    expect(markup).toContain("Collège");
    expect(markup).toContain("1 rue du Collège, Paris");
    expect(markup).toContain("Modifier");
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).toContain("Version 3");
    const empty = renderToStaticMarkup(
      createElement(DestinationsSection, {
        destinations: [],
        onChanged: () => undefined,
      }),
    );
    expect(empty).toContain("Aucune destination enregistrée");
    expect(empty).not.toContain("<form");
  });

  it("résume les statuts sans afficher les formulaires et leurs aperçus", () => {
    const markup = renderToStaticMarkup(
      createElement(StatusesSection, {
        statuses: [status],
        onChanged: () => undefined,
      }),
    );
    expect(markup).not.toContain("<form");
    expect(markup).not.toContain("Aperçu accessible");
    expect(markup).toContain("Nouveau statut");
    expect(markup).toContain("À visiter");
    expect(markup).toContain("Modifier");
    expect(markup).toContain("Code to_visit");
    const empty = renderToStaticMarkup(
      createElement(StatusesSection, {
        statuses: [],
        onChanged: () => undefined,
      }),
    );
    expect(empty).toContain("Aucun statut enregistré");
  });

  it("résume les métadonnées avec leurs états français sans formulaire", () => {
    const markup = renderToStaticMarkup(
      createElement(DefinitionsSection, {
        definitions: [definition],
        onChanged: () => undefined,
      }),
    );
    expect(markup).not.toContain("<form");
    expect(markup).toContain("Nouvelle métadonnée");
    expect(markup).toContain("Cave");
    expect(markup).toContain("Booléen");
    expect(markup).toContain("Active");
    expect(markup).toContain("Filtrable");
    expect(markup).toContain("Clé storage.cellar");
    const empty = renderToStaticMarkup(
      createElement(DefinitionsSection, {
        definitions: [],
        onChanged: () => undefined,
      }),
    );
    expect(empty).toContain("Aucune métadonnée enregistrée");
  });

  it("garde une action Annuler dans le formulaire ouvert à la demande", () => {
    const markup = renderToStaticMarkup(
      createElement(StatusForm, {
        statuses: [status],
        status,
        onChanged: () => undefined,
        onDone: () => undefined,
      }),
    );
    expect(markup).toContain("Modifier À visiter");
    expect(markup).toContain(">Annuler</button>");
    expect(markup).toContain("Enregistrer le statut");
    expect(markup).toContain("Aperçu accessible");
  });
});

describe("erreurs et conflits de la configuration", () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  let repository: Repository;

  beforeEach(async () => {
    database = await createTestDatabase();
    repository = new Repository(database.db);
  });

  afterEach(async () => {
    await database?.dispose();
  });

  it("refuse une modification de destination avec une version obsolète", async () => {
    const created = await repository.createDestination(
      destinationInputSchema.parse({
        name: "Destination de test",
        address_label: "2 rue du Test, Paris",
        latitude: null,
        longitude: null,
        active: false,
      }),
      10,
    );
    const input = {
      name: created.name,
      address_label: created.address_label,
      latitude: null,
      longitude: null,
      active: false,
    };
    const updated = await repository.updateDestination(
      created.id,
      destinationUpdateSchema.parse({ ...input, version: 1 }),
      10,
    );
    expect(updated.version).toBe(2);
    await expect(
      repository.updateDestination(
        created.id,
        destinationUpdateSchema.parse({ ...input, version: 1 }),
        10,
      ),
    ).rejects.toMatchObject({ status: 409 });
  });

  it("conserve les erreurs explicites de doublon de statut et de métadonnée", async () => {
    const statusInput = statusInputSchema.parse({
      code: "ux_test_status",
      label: "Statut de test",
      color: "#177245",
      sort_order: 20,
      is_candidate: true,
      active: true,
    });
    await repository.createStatus(statusInput);
    await expect(repository.createStatus(statusInput)).rejects.toMatchObject({
      status: 400,
    });
    const definitionInput = metadataDefinitionSchema.parse({
      key: "ux_test.field",
      value_type: "text",
      filterable: false,
      state: "active",
    });
    await repository.createMetadataDefinition(definitionInput, "user");
    await expect(
      repository.createMetadataDefinition(definitionInput, "user"),
    ).rejects.toMatchObject({ status: 400 });
  });
});
