import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { businessActionProposalSchema } from "../src/shared/business-actions";
import type {
  ListingObservation,
  PropertyDetail,
  PropertyPhoto,
  PropertyUrl,
} from "../src/shared/types";
import {
  locationReviewSchema,
  listingObservationSchema,
  photoCreateSchema,
  propertyCreateSchema,
  userLocationSchema,
} from "../src/shared/validation";
import { AddressEnrichmentService } from "../src/worker/address-enrichment";
import { selectBanAddress } from "../src/worker/ban-motis";
import { AuthService } from "../src/worker/auth";
import { BusinessActionService } from "../src/worker/business-actions";
import type { Row } from "../src/worker/db";
import type { Env } from "../src/worker/env";
import { handleMcp } from "../src/worker/mcp";
import { Repository } from "../src/worker/repository";
import { createTestDatabase, testEnv } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let repository: Repository;
let env: Env;
let secret: string;

beforeEach(async () => {
  database = await createTestDatabase();
  repository = new Repository(database.db);
  env = testEnv(database.db);
  secret = (
    await new AuthService(database.db, env).createAgentKey("address-test")
  ).secret;
});

afterEach(async () => {
  await database?.dispose();
});

interface Fixture {
  property: PropertyDetail;
  listing: PropertyUrl;
  observation: ListingObservation;
  photo: PropertyPhoto;
}

async function createFixture(withCurrent = false): Promise<Fixture> {
  let property = await repository.createProperty(
    propertyCreateSchema.parse({
      status_code: "to_visit",
      address_label: "10 rue des Preuves, Paris",
      price_eur: 800_000,
      surface_m2: 65,
      bedrooms: null,
      bedrooms_status: "unknown",
      urls: ["https://listings.test/fixture-address"],
    }),
    "user",
  );
  const listing = property.urls[0]!;
  property = await repository.addListingObservation(
    property.id,
    listingObservationSchema.parse({
      url: listing.url,
      version: property.version,
      price_eur: 795_000,
      bedrooms_status: "unknown",
      source: "fixture",
    }),
    "user",
  );
  const observation = property.listing_observations[0]!;
  property = await repository.addPhoto(property.id, {
    version: property.version,
    url_id: listing.id,
    url: "https://images.test/facade.jpg",
    caption: "Façade de la fixture",
    position: 0,
  });
  const photo = property.photos[0]!;
  if (withCurrent) {
    property = await repository.addLocation(
      property.id,
      userLocationSchema.parse({
        version: property.version,
        normalized_address: "10 rue des Preuves, Paris",
        latitude: 48.85,
        longitude: 2.35,
        uncertainty_radius_m: 500,
        precision: "approximate",
        source: "user",
        reason: "Position initiale non vérifiée",
        verified_by_user: false,
      }),
      "user",
    );
  }
  return { property, listing, observation, photo };
}

function enrichmentInput(
  property: PropertyDetail,
  photo: PropertyPhoto,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    property_id: property.id,
    version: property.version,
    candidate_address: "12 rue des Preuves, Paris",
    uncertainty_radius_m: 125,
    reported_confidence: 0.42,
    justification: "Adresse déduite des preuves explicitement associées",
    evidence: [{ type: "photo", reference: photo.id, detail: null }],
    idempotency_key: "address-enrichment-0001",
    latitude: 48.851,
    longitude: 2.351,
    precision: "approximate",
    ...overrides,
  };
}

async function mcpRpc(method: string, params: unknown) {
  const response = await handleMcp(
    new Request("https://taniere.test/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    }),
    env,
    repository,
  );
  return (await response.json()) as {
    result?: {
      tools?: Array<{ name: string }>;
      structuredContent?: Record<string, unknown>;
      isError?: boolean;
    };
  };
}

describe("photos et preuves associées", () => {
  it("enregistre une photo utilisateur HTTPS et refuse les URL ou annonces non sûres", async () => {
    const fixture = await createFixture();
    expect(fixture.photo).toMatchObject({
      property_id: fixture.property.id,
      url_id: fixture.listing.id,
      caption: "Façade de la fixture",
    });
    expect(() =>
      photoCreateSchema.parse({
        version: 1,
        url: "http://images.test/insecure.jpg",
      }),
    ).toThrow();
    expect(() =>
      photoCreateSchema.parse({
        version: 1,
        url: "https://user:secret@images.test/private.jpg",
      }),
    ).toThrow();

    const other = await repository.createProperty(
      propertyCreateSchema.parse({
        status_code: "to_visit",
        address_label: "Autre fixture",
        price_eur: 500_000,
        surface_m2: 40,
        bedrooms: null,
        bedrooms_status: "unknown",
        urls: ["https://listings.test/other"],
      }),
      "user",
    );
    await expect(
      repository.addPhoto(fixture.property.id, {
        version: fixture.property.version,
        url_id: other.urls[0]!.id,
        url: "https://images.test/other.jpg",
        caption: "Autre fixture",
        position: 1,
      }),
    ).rejects.toThrow(/appartient pas/);
  });

  it("refuse une preuve étrangère avant tout appel PRIM", async () => {
    const fixture = await createFixture();
    const other = await createFixture();
    const prim = { searchAddress: vi.fn() };
    const service = new AddressEnrichmentService(database.db, repository, prim);
    await expect(
      service.propose(
        enrichmentInput(fixture.property, other.photo, {
          idempotency_key: "foreign-address-0001",
          latitude: undefined,
          longitude: undefined,
        }),
      ),
    ).rejects.toThrow(/explicitement associée/);
    expect(prim.searchAddress).not.toHaveBeenCalled();
  });
});

describe("enrichissement d’adresse idempotent", () => {
  it("géocode une fois, conserve la position courante et trace toutes les preuves", async () => {
    const fixture = await createFixture(true);
    const currentId = fixture.property.location!.id;
    const prim = {
      searchAddress: vi.fn(async () => [
        {
          id: "prim-fixture",
          label: "12 rue des Preuves, Paris",
          latitude: 48.852,
          longitude: 2.352,
          precision: "rooftop" as const,
          confidence: 0.8,
          source_reference: "prim-fixture",
        },
      ]),
    };
    const service = new AddressEnrichmentService(database.db, repository, prim);
    const input = enrichmentInput(fixture.property, fixture.photo, {
      latitude: undefined,
      longitude: undefined,
      precision: undefined,
      evidence: [
        { type: "listing", reference: fixture.listing.id, detail: null },
        {
          type: "observation",
          reference: fixture.observation.id,
          detail: "Prix observed pour la fixture",
        },
        { type: "photo", reference: fixture.photo.id, detail: null },
      ],
    });
    const first = await service.propose(input);
    expect(first.replayed).toBe(false);
    expect(first.property.location!.id).toBe(currentId);
    const proposal = first.property.locations.find(
      (location) => location.id === first.location_id,
    )!;
    expect(proposal).toMatchObject({
      status: "proposed",
      uncertainty_radius_m: 125,
      reported_confidence: 0.42,
      validated_confidence: null,
      verified_by_user: false,
      author: "agent",
      source: "prim",
      precision: "rooftop",
    });
    expect(proposal.evidence.map((item) => item.type).sort()).toEqual([
      "listing",
      "observation",
      "photo",
    ]);

    const replay = await service.propose(input);
    expect(replay).toMatchObject({
      location_id: first.location_id,
      replayed: true,
    });
    expect(replay.property.locations).toHaveLength(2);
    expect(prim.searchAddress).toHaveBeenCalledTimes(1);
    await expect(
      service.propose({ ...input, candidate_address: "Adresse différente" }),
    ).rejects.toThrow(/idempotence/);
  });

  it("exige le choix explicite d’un candidat BAN ambigu", async () => {
    const fixture = await createFixture();
    const candidates = [
      {
        id: "ban-a",
        label: "10 rue des Preuves, Paris 75008",
        latitude: 48.851,
        longitude: 2.351,
        precision: "approximate" as const,
        confidence: 0.68,
        source_reference: "ban-a",
        result_type: "street",
      },
      {
        id: "ban-b",
        label: "10 rue des Preuves, Paris 75011",
        latitude: 48.852,
        longitude: 2.352,
        precision: "approximate" as const,
        confidence: 0.67,
        source_reference: "ban-b",
        result_type: "street",
      },
    ];
    const service = new AddressEnrichmentService(database.db, repository, {
      source: "ban",
      searchAddress: vi.fn().mockResolvedValue(candidates),
      selectAddress: selectBanAddress,
    });
    const input = enrichmentInput(fixture.property, fixture.photo, {
      latitude: undefined,
      longitude: undefined,
      precision: undefined,
    });
    await expect(service.propose(input)).rejects.toMatchObject({
      code: "ambiguous_address",
    });
    expect(
      (await repository.getProperty(fixture.property.id)).locations,
    ).toHaveLength(0);

    const selected = await service.propose({
      ...input,
      geocode_result_id: "ban-b",
    });
    expect(selected.property.locations[0]).toMatchObject({
      status: "proposed",
      source: "ban",
      source_reference: "ban-b",
      latitude: 48.852,
      longitude: 2.352,
    });
  });

  it("accepte des coordonnées fournies sans PRIM et refuse un rayon nul", async () => {
    const fixture = await createFixture();
    const service = new AddressEnrichmentService(database.db, repository);
    const result = await service.propose(
      enrichmentInput(fixture.property, fixture.photo),
    );
    expect(result.property.locations[0]).toMatchObject({
      status: "proposed",
      source: "agent_evidence",
      precision: "approximate",
    });
    await expect(
      service.propose(
        enrichmentInput(result.property, fixture.photo, {
          idempotency_key: "missing-address-0001",
          latitude: undefined,
          longitude: undefined,
        }),
      ),
    ).rejects.toThrow(/coordonnées/);
    await expect(
      service.propose(
        enrichmentInput(result.property, fixture.photo, {
          idempotency_key: "zero-radius-0001",
          uncertainty_radius_m: 0,
        }),
      ),
    ).rejects.toThrow();
    await expect(
      service.propose(
        enrichmentInput(result.property, fixture.photo, {
          idempotency_key: "agent-verified-0001",
          verified_by_user: true,
        }),
      ),
    ).rejects.toThrow();
    await expect(
      service.propose(
        enrichmentInput(result.property, fixture.photo, {
          idempotency_key: "agent-validated-0001",
          validated_confidence: 0.99,
        }),
      ),
    ).rejects.toThrow();
  });

  it("ne laisse aucune localisation ou liaison orpheline après un conflit", async () => {
    const fixture = await createFixture();
    const service = new AddressEnrichmentService(database.db, repository);
    await service.propose(
      enrichmentInput(fixture.property, fixture.photo, {
        idempotency_key: "atomic-address-0001",
      }),
    );
    await expect(
      service.propose(
        enrichmentInput(fixture.property, fixture.photo, {
          idempotency_key: "atomic-address-0002",
        }),
      ),
    ).rejects.toThrow(/version/);
    const locations = await database.db
      .prepare("SELECT COUNT(*) AS count FROM property_locations")
      .first<Row>();
    const links = await database.db
      .prepare("SELECT COUNT(*) AS count FROM address_enrichment_proposals")
      .first<Row>();
    expect(locations?.count).toBe(1);
    expect(links?.count).toBe(1);
  });

  it("corrige, accepte et refuse chaque proposition séparément", async () => {
    const fixture = await createFixture(true);
    const currentId = fixture.property.location!.id;
    const service = new AddressEnrichmentService(database.db, repository);
    const first = await service.propose(
      enrichmentInput(fixture.property, fixture.photo, {
        idempotency_key: "review-address-0001",
      }),
    );
    const second = await service.propose(
      enrichmentInput(first.property, fixture.photo, {
        idempotency_key: "review-address-0002",
        candidate_address: "14 rue des Preuves, Paris",
      }),
    );
    const secondProposal = second.property.locations.find(
      (location) => location.id === second.location_id,
    )!;

    const modified = await repository.reviewLocation(
      first.location_id,
      locationReviewSchema.parse({
        version: second.property.version,
        action: "modify",
        normalized_address: "12 bis rue des Preuves, Paris",
        latitude: 48.853,
        longitude: 2.353,
        uncertainty_radius_m: 75,
        reason: "Correction utilisateur",
        reported_confidence: null,
        verified_by_user: true,
        validated_confidence: 0.99,
      }),
    );
    expect(
      modified.locations.find((location) => location.id === first.location_id),
    ).toMatchObject({
      status: "proposed",
      normalized_address: "12 bis rue des Preuves, Paris",
      uncertainty_radius_m: 75,
      reported_confidence: null,
      validated_confidence: null,
      verified_by_user: false,
    });
    expect(modified.location!.id).toBe(currentId);
    expect(
      modified.locations.find((location) => location.id === second.location_id)
        ?.status,
    ).toBe("proposed");

    const accepted = await repository.reviewLocation(
      first.location_id,
      locationReviewSchema.parse({
        version: modified.version,
        action: "accept",
        uncertainty_radius_m: 75,
        verified_by_user: true,
        validated_confidence: 0.9,
      }),
    );
    expect(accepted.location!.id).toBe(first.location_id);
    expect(
      accepted.locations.find((location) => location.id === currentId)?.status,
    ).toBe("historical");
    expect(
      accepted.locations.find((location) => location.id === second.location_id)
        ?.status,
    ).toBe("proposed");

    const rejected = await repository.reviewLocation(
      secondProposal.id,
      locationReviewSchema.parse({
        version: accepted.version,
        action: "reject",
        review_note: "Refus individuel",
      }),
    );
    expect(rejected.location!.id).toBe(first.location_id);
    expect(
      rejected.locations.find((location) => location.id === secondProposal.id)
        ?.status,
    ).toBe("rejected");
  });
});

describe("action métier et contrat MCP", () => {
  it("exécute property.enrich_address après revue sans promouvoir la localisation", async () => {
    const fixture = await createFixture(true);
    const currentId = fixture.property.location!.id;
    const address = new AddressEnrichmentService(database.db, repository);
    const actions = new BusinessActionService(database.db, repository, address);
    expect(
      await actions.getBusinessAction("property.enrich_address"),
    ).toMatchObject({
      executor_key: null,
      executor_status: "available",
    });
    expect(
      (
        await new BusinessActionService(
          database.db,
          repository,
        ).getBusinessAction("property.enrich_address")
      ).executor_status,
    ).toBe("integration_required");

    const proposal = await actions.proposeBusinessAction(
      businessActionProposalSchema.parse({
        action_key: "property.enrich_address",
        action_version: 1,
        parameters: {
          candidate_address: "12 rue des Preuves, Paris",
          uncertainty_radius_m: 150,
          reported_confidence: 0.5,
          evidence_refs: [
            `listing:${fixture.listing.id}`,
            `photo:${fixture.photo.id}`,
          ],
          latitude: 48.851,
          longitude: 2.351,
          precision: "approximate",
        },
        justification: "Action relue et acceptée par la fixture utilisateur",
        evidence: [],
        target_versions: [
          {
            target_type: "property",
            target_id: fixture.property.id,
            version: fixture.property.version,
          },
        ],
        idempotency_key: "business-address-0001",
      }),
      "agent",
    );
    expect(proposal.status).toBe("proposed");
    const accepted = await actions.reviewBusinessActionProposal(
      proposal.id,
      { version: proposal.version, action: "accept" },
      "user",
    );
    const executed = await actions.executeBusinessActionProposal(
      proposal.id,
      { version: accepted.version },
      "user",
    );
    expect(executed).toMatchObject({
      status: "executed",
      execution_result: { location_status: "proposed" },
    });
    const locationId = executed.execution_result!.location_id as string;
    const property = await repository.getProperty(fixture.property.id);
    expect(property.location!.id).toBe(currentId);
    expect(
      property.locations.find((location) => location.id === locationId),
    ).toMatchObject({ status: "proposed", verified_by_user: false });
  });

  it("expose l’enrichissement d’adresse et retourne docs_version lors de l’appel", async () => {
    const fixture = await createFixture();
    const tools = await mcpRpc("tools/list", {});
    expect(tools.result?.tools).toHaveLength(33);
    expect(tools.result?.tools?.map((tool) => tool.name)).toContain(
      "propose_address_enrichment",
    );
    const response = await mcpRpc("tools/call", {
      name: "propose_address_enrichment",
      arguments: enrichmentInput(fixture.property, fixture.photo, {
        idempotency_key: "mcp-address-0001",
      }),
    });
    expect(response.result?.isError).toBe(false);
    expect(response.result?.structuredContent).toMatchObject({
      location_id: expect.any(String),
      replayed: false,
      docs_version: "1.13.1",
    });
  });
});
