import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Repository } from "../src/worker/repository";
import {
  listingObservationSchema,
  mergeProposalInputSchema,
  mergeProposalReviewSchema,
  propertyCreateSchema,
  propertyUpdateSchema,
  urlVerificationSchema,
} from "../src/shared/validation";
import { createTestDatabase } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let repository: Repository;

beforeEach(async () => {
  database = await createTestDatabase();
  repository = new Repository(database.db);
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

describe("repository D1 consolidé", () => {
  it("applique les migrations et conserve une chambre inconnue à null", async () => {
    const property = await repository.createProperty(
      propertyCreateSchema.parse(base),
      "user",
    );
    expect(property.bedrooms).toBeNull();
    expect(property.bedrooms_status).toBe("unknown");
    expect(property.numeric_id).toBe(1);
    const definitions = await repository.listMetadataDefinitions();
    expect(definitions.map((definition) => definition.key)).toEqual(
      expect.arrayContaining(["storage.cellar", "bathroom.type"]),
    );
  });

  it("refuse les états de chambres incohérents et les versions obsolètes", async () => {
    expect(() => propertyCreateSchema.parse({ ...base, bedrooms: 0 })).toThrow(
      /jamais converti/,
    );
    const property = await repository.createProperty(
      propertyCreateSchema.parse(base),
      "user",
    );
    await repository.updateProperty(
      property.id,
      propertyUpdateSchema.parse({
        version: 1,
        bedrooms: 2,
        bedrooms_status: "confirmed",
      }),
      "user",
    );
    await expect(
      repository.updateProperty(
        property.id,
        propertyUpdateSchema.parse({ version: 1, address_label: "Conflit" }),
        "user",
      ),
    ).rejects.toThrow(/version/);
  });

  it("conserve les observations concurrentes et le suivi manuel des liens", async () => {
    const property = await repository.createProperty(
      propertyCreateSchema.parse({
        ...base,
        urls: ["https://listings.example/a", "https://listings.example/b"],
      }),
      "user",
    );
    const first = await repository.addListingObservation(
      property.id,
      listingObservationSchema.parse({
        url: "https://listings.example/a",
        version: property.version,
        price_eur: 810_000,
        surface_m2: 66,
        bedrooms: 2,
        bedrooms_status: "confirmed",
        source: "Annonce A",
      }),
      "agent",
    );
    const second = await repository.addListingObservation(
      first.id,
      listingObservationSchema.parse({
        url: "https://listings.example/b",
        version: first.version,
        price_eur: 795_000,
        surface_m2: 63,
        bedrooms: null,
        bedrooms_status: "disputed",
        service_rooms: 1,
        source: "Annonce B",
      }),
      "agent",
    );
    expect(second.price_eur).toBe(800_000);
    expect(second.listing_observations).toHaveLength(2);
    expect(
      second.listing_observations.map((observation) => observation.price_eur),
    ).toEqual(expect.arrayContaining([810_000, 795_000]));

    const url = second.urls.find((candidate) => candidate.url.endsWith("/a"));
    expect(url).toBeDefined();
    const verified = await repository.verifyPropertyUrl(
      url!.id,
      urlVerificationSchema.parse({
        version: second.version,
        link_status: "expired",
        availability: "unavailable",
        verified_at: "2026-12-28T00:00:00.000Z",
      }),
    );
    expect(
      verified.urls.find((candidate) => candidate.id === url!.id),
    ).toMatchObject({
      last_verified_at: "2026-12-28T00:00:00.000Z",
      link_status: "expired",
      availability: "unavailable",
    });

    const reordered = await repository.updateProperty(
      verified.id,
      propertyUpdateSchema.parse({
        version: verified.version,
        urls: ["https://listings.example/b", "https://listings.example/a"],
      }),
      "user",
    );
    expect(reordered.urls.map((candidate) => candidate.id)).toEqual([
      second.urls[1]!.id,
      second.urls[0]!.id,
    ]);
    expect(reordered.listing_observations).toHaveLength(2);
  });

  it("propose puis accepte une fusion non destructive avec versions atomiques", async () => {
    const source = await repository.createProperty(
      propertyCreateSchema.parse({ ...base, address_label: "Source" }),
      "user",
    );
    const target = await repository.createProperty(
      propertyCreateSchema.parse({ ...base, address_label: "Cible" }),
      "agent",
    );
    const proposal = await repository.proposeMerge(
      mergeProposalInputSchema.parse({
        source_property_id: source.id,
        target_property_id: target.id,
        source_version: source.version,
        target_version: target.version,
        reason: "Même adresse et mêmes photos",
      }),
      "agent",
    );
    expect(proposal.status).toBe("proposed");
    const mergedTarget = await repository.reviewMergeProposal(
      proposal.id,
      mergeProposalReviewSchema.parse({
        action: "accept",
        source_version: source.version,
        target_version: target.version,
        review_note: "Doublon confirmé",
      }),
    );
    const mergedSource = await repository.getProperty(source.id);
    expect(mergedSource.status_code).toBe("merged");
    expect(mergedSource.merged_into_property_id).toBe(target.id);
    expect(mergedSource.address_label).toBe("Source");
    expect(mergedTarget.version).toBe(target.version + 1);
    expect(
      (
        await repository.listProperties({
          candidates_only: true,
          destination_limits: [],
        })
      ).map((property) => property.id),
    ).not.toContain(source.id);
  });
});
