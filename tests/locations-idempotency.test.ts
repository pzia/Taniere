import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Repository } from "../src/worker/repository";
import { Repository as D1Repository } from "../src/worker/repository";
import {
  agentLocationSchema,
  agentPropertyCreateSchema,
  locationReviewSchema,
  propertyCreateSchema,
  propertyUpdateSchema,
  userLocationSchema,
} from "../src/shared/validation";
import { createTestDatabase } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let repository: Repository;

beforeEach(async () => {
  database = await createTestDatabase();
  repository = new D1Repository(database.db);
});

afterEach(async () => {
  await database?.dispose();
});

const base = {
  status_code: "to_visit",
  address_label: "10 rue du Test, Paris",
  price_eur: 800_000,
  surface_m2: 65,
  bedrooms: null,
  bedrooms_status: "unknown",
} as const;

const location = {
  normalized_address: "10 rue du Test, Paris",
  latitude: 48.85,
  longitude: 2.35,
  precision: "manual",
  source: "user",
  reason: "Vérification manuelle",
} as const;

describe("idempotence et propriété des notes", () => {
  it("rejoue une création MCP avec la même clé et refuse un corps différent", async () => {
    const input = agentPropertyCreateSchema.parse({
      ...base,
      idempotency_key: "creation-test-0001",
    });
    const first = await repository.createProperty(input, "agent");
    const second = await repository.createProperty(input, "agent");
    expect(second.id).toBe(first.id);
    expect(second.numeric_id).toBe(first.numeric_id);
    const different = agentPropertyCreateSchema.parse({
      ...base,
      price_eur: 900_000,
      idempotency_key: "creation-test-0001",
    });
    await expect(repository.createProperty(different, "agent")).rejects.toThrow(
      /idempotence/,
    );
  });

  it("laisse l’agent écrire ses notes sans modifier user_notes", async () => {
    const property = await repository.createProperty(
      propertyCreateSchema.parse({ ...base, user_notes: "privé" }),
      "user",
    );
    const updated = await repository.updateAgentNotes(
      property.id,
      property.version,
      "Question agent",
    );
    expect(updated.agent_notes).toBe("Question agent");
    expect(updated.agent_notes_last_writer).toBe("agent");
    expect(updated.user_notes).toBe("privé");
    await expect(
      repository.updateProperty(
        property.id,
        propertyUpdateSchema.parse({
          version: updated.version,
          user_notes: "altération",
        }),
        "agent",
      ),
    ).rejects.toThrow(/utilisateur/);
  });
});

describe("localisations versionnées", () => {
  it("réserve le rayon zéro à une vérification manuelle explicite", async () => {
    const property = await repository.createProperty(
      propertyCreateSchema.parse(base),
      "user",
    );
    await expect(
      repository.addLocation(
        property.id,
        userLocationSchema.parse({
          ...location,
          version: property.version,
          uncertainty_radius_m: 0,
          verified_by_user: false,
        }),
        "user",
      ),
    ).rejects.toThrow(/rayon nul/);
    const verified = await repository.addLocation(
      property.id,
      userLocationSchema.parse({
        ...location,
        version: property.version,
        uncertainty_radius_m: 0,
        verified_by_user: true,
        validated_confidence: 0.95,
      }),
      "user",
    );
    expect(verified.location).toMatchObject({
      uncertainty_radius_m: 0,
      verified_by_user: true,
      validated_confidence: 0.95,
    });
  });

  it("crée seulement une proposition sur une position vérifiée", async () => {
    const property = await repository.createProperty(
      propertyCreateSchema.parse(base),
      "user",
    );
    const current = await repository.addLocation(
      property.id,
      userLocationSchema.parse({
        ...location,
        version: property.version,
        uncertainty_radius_m: 0,
        verified_by_user: true,
      }),
      "user",
    );
    const currentId = current.location!.id;
    const proposed = await repository.addLocation(
      current.id,
      agentLocationSchema.parse({
        ...location,
        version: current.version,
        uncertainty_radius_m: 150,
        precision: "approximate",
        source: "prim",
        reason: "Meilleure adresse PRIM",
        reported_confidence: 0.8,
      }),
      "agent",
    );
    expect(proposed.location!.id).toBe(currentId);
    expect(
      proposed.locations.find((item) => item.status === "proposed"),
    ).toMatchObject({
      uncertainty_radius_m: 150,
      verified_by_user: false,
      validated_confidence: null,
      author: "agent",
    });
  });

  it("conserve une position libre et crée seulement une proposition agent", async () => {
    const property = await repository.createProperty(
      propertyCreateSchema.parse(base),
      "user",
    );
    const current = await repository.addLocation(
      property.id,
      userLocationSchema.parse({
        ...location,
        version: property.version,
        uncertainty_radius_m: 300,
        verified_by_user: false,
      }),
      "user",
    );
    const oldId = current.location!.id;
    const proposed = await repository.addLocation(
      current.id,
      agentLocationSchema.parse({
        ...location,
        version: current.version,
        uncertainty_radius_m: 100,
        precision: "rooftop",
        source: "prim",
        reason: "Position toits",
      }),
      "agent",
    );
    expect(proposed.location!.id).toBe(oldId);
    expect(proposed.location!.uncertainty_radius_m).toBe(300);
    expect(proposed.locations.find((item) => item.id === oldId)?.status).toBe(
      "current",
    );
    expect(
      proposed.locations.find((item) => item.status === "proposed"),
    ).toMatchObject({ uncertainty_radius_m: 100, author: "agent" });
  });

  it("refuse d’accepter une proposition sans rayon", async () => {
    const property = await repository.createProperty(
      propertyCreateSchema.parse(base),
      "user",
    );
    const current = await repository.addLocation(
      property.id,
      userLocationSchema.parse({
        ...location,
        version: property.version,
        uncertainty_radius_m: 0,
        verified_by_user: true,
      }),
      "user",
    );
    const proposed = await repository.addLocation(
      current.id,
      agentLocationSchema.parse({
        ...location,
        version: current.version,
        uncertainty_radius_m: null,
        precision: "approximate",
        source: "prim",
        reason: "Adresse à confirmer",
      }),
      "agent",
    );
    const proposal = proposed.locations.find(
      (item) => item.status === "proposed",
    )!;
    await expect(
      repository.reviewLocation(
        proposal.id,
        locationReviewSchema.parse({
          version: proposed.version,
          action: "accept",
          uncertainty_radius_m: null,
          verified_by_user: false,
        }),
      ),
    ).rejects.toThrow(/rayon/);
  });
});
