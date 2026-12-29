import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProposalCard } from "../src/components/BusinessActionsPanel";
import {
  EXTERNAL_PROPERTY_RESULTS_ACTION_KEY,
  externalPropertyResultsSubmissionSchema,
  serializeExternalPropertyResults,
} from "../src/shared/external-property-results";
import type { ExternalPropertyResultsSubmission } from "../src/shared/external-property-results";
import type { PropertyDetail } from "../src/shared/types";
import {
  destinationInputSchema,
  propertyCreateSchema,
  propertyUpdateSchema,
} from "../src/shared/validation";
import { AuthService } from "../src/worker/auth";
import { BusinessActionService } from "../src/worker/business-actions";
import type { Env } from "../src/worker/env";
import { executeExternalPropertyResults } from "../src/worker/external-property-results";
import { handleMcp } from "../src/worker/mcp";
import { Repository } from "../src/worker/repository";
import { createTestDatabase, testEnv } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let env: Env;
let repository: Repository;
let service: BusinessActionService;
let reference: PropertyDetail;

beforeEach(async () => {
  database = await createTestDatabase();
  env = testEnv(database.db);
  repository = new Repository(database.db);
  service = new BusinessActionService(database.db, repository);
  reference = await repository.createProperty(
    propertyCreateSchema.parse({
      status_code: "to_visit",
      address_label: "Fixture référence externe",
      price_eur: 500_000,
      surface_m2: 50,
      bedrooms: null,
      bedrooms_status: "unknown",
    }),
    "user",
  );
});

afterEach(async () => {
  await database?.dispose();
});

function submission(
  propertyId = reference.id,
): ExternalPropertyResultsSubmission {
  return externalPropertyResultsSubmissionSchema.parse({
    context: {
      reference_property_ids: [propertyId],
      source_keys: ["agencessaintferdinand"],
      max_results_per_source: 1,
      criteria: { include_unavailable: false },
      destination_limits: [],
    },
    results: [
      {
        address_label: "Fixture résultat externe",
        price_eur: 600_000,
        surface_m2: 55,
        bedrooms: 1,
        bedrooms_status: "confirmed",
        description: "Description fixture non fiable",
        status_code: "to_visit",
        source: {
          key: "agencessaintferdinand",
          label: "Saint Ferdinand fixture",
          source_reference: "fixture-ref-001",
          url: "https://www.agencessaintferdinand.com/property/fixture-externe/?utm_source=test",
          observed_at: "2026-12-29T06:00:00Z",
          availability: "available",
          extraction_method: "api",
          raw_values: {
            price: "600000 EUR",
            surface: "55 m²",
            bedrooms: "1",
          },
        },
        similarity: {
          score: 0.8,
          justification: "Surface et secteur proches de la fixture",
          reference_property_ids: [propertyId],
        },
        destination_checks: [],
        possible_duplicate_property_ids: [],
        review_action: "create",
      },
    ],
    source_errors: [],
    justification: "Soumission fixture pour revue utilisateur",
    idempotency_key: "external-fixture-0001",
  });
}

async function proposeAndAccept(input: ExternalPropertyResultsSubmission) {
  const proposal = await service.proposeExternalPropertyResults(input, "agent");
  expect(proposal.status).toBe("proposed");
  const accepted = await service.reviewBusinessActionProposal(
    proposal.id,
    { version: proposal.version, action: "accept" },
    "user",
  );
  return { proposal, accepted };
}

async function mcpCall(
  name: string,
  args: Record<string, unknown>,
  secret: string,
) {
  const response = await handleMcp(
    new Request("https://taniere.test/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${secret}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
    env,
    repository,
  );
  return (await response.json()) as {
    result?: {
      structuredContent?: Record<string, unknown>;
      isError?: boolean;
    };
  };
}

describe("schéma de résultats immobiliers externes", () => {
  it("refuse sources non activées, quotas, indisponibilités et valeurs hors critères", () => {
    expect(() => submission()).not.toThrow();
    const defaults = structuredClone(submission());
    Reflect.deleteProperty(defaults.context, "criteria");
    Reflect.deleteProperty(defaults.context, "destination_limits");
    const parsedDefaults =
      externalPropertyResultsSubmissionSchema.parse(defaults);
    expect(parsedDefaults.context.criteria.include_unavailable).toBe(false);
    expect(parsedDefaults.context.destination_limits).toEqual([]);

    const unknown = structuredClone(submission());
    unknown.context.source_keys = ["unknown_source"];
    unknown.results[0]!.source.key = "unknown_source";
    expect(() =>
      externalPropertyResultsSubmissionSchema.parse(unknown),
    ).toThrow(/Source inconnue/);

    const candidate = structuredClone(submission());
    candidate.context.source_keys = ["alma_immobilier"];
    candidate.results[0]!.source.key = "alma_immobilier";
    candidate.results[0]!.source.url =
      "https://www.alma-immobilier.com/fixture";
    expect(() =>
      externalPropertyResultsSubmissionSchema.parse(candidate),
    ).toThrow(/Source non activée/);

    const guided = structuredClone(submission());
    guided.context.source_keys = ["bellesdemeures"];
    guided.results[0]!.source.key = "bellesdemeures";
    guided.results[0]!.source.url =
      "https://www.bellesdemeures.com/annonces/fixture";
    guided.results[0]!.source.extraction_method = "guided";
    expect(() =>
      externalPropertyResultsSubmissionSchema.parse(guided),
    ).not.toThrow();
    guided.results[0]!.source.extraction_method = "html";
    expect(() => externalPropertyResultsSubmissionSchema.parse(guided)).toThrow(
      /recherche guidée/,
    );

    const quota = structuredClone(submission());
    const second = structuredClone(quota.results[0]!);
    second.address_label = "Fixture second résultat";
    second.source.url =
      "https://www.agencessaintferdinand.com/property/fixture-second/";
    quota.results.push(second);
    expect(() => externalPropertyResultsSubmissionSchema.parse(quota)).toThrow(
      /Quota dépassé/,
    );

    const unavailable = structuredClone(submission());
    unavailable.results[0]!.source.availability = "unavailable";
    expect(() =>
      externalPropertyResultsSubmissionSchema.parse(unavailable),
    ).toThrow(/include_unavailable/);

    const filtered = structuredClone(submission());
    filtered.context.criteria.min_price_eur = 700_000;
    expect(() =>
      externalPropertyResultsSubmissionSchema.parse(filtered),
    ).toThrow(/critères structurés/);

    const unknownBedrooms = structuredClone(submission());
    unknownBedrooms.results[0]!.bedrooms = 0;
    unknownBedrooms.results[0]!.bedrooms_status = "unknown";
    expect(() =>
      externalPropertyResultsSubmissionSchema.parse(unknownBedrooms),
    ).toThrow(/jamais converti en zéro/);
  });

  it("impose une durée strictement inférieure à chaque seuil de destination", async () => {
    const destination = await repository.createDestination(
      destinationInputSchema.parse({
        name: "Fixture destination externe",
        address_label: "Fixture destination, Paris",
        latitude: null,
        longitude: null,
        active: true,
      }),
      10,
    );
    const valid = structuredClone(submission());
    valid.context.destination_limits = [
      { destination_id: destination.id, max_seconds: 1_800 },
    ];
    expect(() => externalPropertyResultsSubmissionSchema.parse(valid)).toThrow(
      /sans durée vérifiable/,
    );
    valid.results[0]!.destination_checks = [
      {
        destination_id: destination.id,
        duration_seconds: 1_800,
        partial: false,
        approximate: false,
      },
    ];
    expect(() => externalPropertyResultsSubmissionSchema.parse(valid)).toThrow(
      /strict n’est pas respecté/,
    );
    valid.results[0]!.destination_checks[0]!.duration_seconds = 1_200;
    expect(() =>
      externalPropertyResultsSubmissionSchema.parse(valid),
    ).not.toThrow();
    await expect(
      service.proposeExternalPropertyResults(valid, "agent"),
    ).resolves.toMatchObject({ status: "proposed" });

    const missing = structuredClone(valid);
    missing.idempotency_key = "external-missing-ref-0001";
    missing.context.reference_property_ids = [crypto.randomUUID()];
    missing.results[0]!.similarity.reference_property_ids = [
      ...missing.context.reference_property_ids,
    ];
    await expect(
      service.proposeExternalPropertyResults(missing, "agent"),
    ).rejects.toThrow(/Bien de référence introuvable/);
  });
});

describe("soumission MCP et revue utilisateur", () => {
  it("reste idempotent et ne donne aucun droit de revue ou exécution à l’agent", async () => {
    const auth = new AuthService(database.db, env);
    const secret = (await auth.createAgentKey("external-results-test")).secret;
    const input = submission();
    const first = await mcpCall(
      "propose_external_property_results",
      input as unknown as Record<string, unknown>,
      secret,
    );
    expect(first.result?.isError).toBe(false);
    const proposal = first.result?.structuredContent?.proposal as {
      id: string;
      status: string;
      version: number;
    };
    expect(proposal).toMatchObject({
      status: "proposed",
      version: 1,
    });
    const replay = await mcpCall(
      "propose_external_property_results",
      input as unknown as Record<string, unknown>,
      secret,
    );
    expect(
      (replay.result?.structuredContent?.proposal as { id: string }).id,
    ).toBe(proposal.id);
    const conflict = await mcpCall(
      "propose_external_property_results",
      {
        ...(input as unknown as Record<string, unknown>),
        justification: "Corps différent avec la même clé",
      },
      secret,
    );
    expect(conflict.result?.isError).toBe(true);

    await expect(
      service.reviewBusinessActionProposal(
        proposal.id,
        { version: 1, action: "accept" },
        "agent",
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      service.executeBusinessActionProposal(
        proposal.id,
        { version: 1 },
        "agent",
      ),
    ).rejects.toMatchObject({ status: 403 });

    const accepted = await service.reviewBusinessActionProposal(
      proposal.id,
      { version: 1, action: "accept" },
      "user",
    );
    expect(accepted.status).toBe("accepted");
    expect(
      await repository.listProperties({
        candidates_only: false,
        destination_limits: [],
        travel_context: "default",
        sort: "updated_desc",
      }),
    ).toHaveLength(1);
  });

  it("valide aussi les paramètres par la route générique et la cible global", async () => {
    const action = await service.getBusinessAction(
      EXTERNAL_PROPERTY_RESULTS_ACTION_KEY,
    );
    expect(action).toMatchObject({
      target: "global",
      executor_status: "available",
    });
    await expect(
      service.createBusinessAction(
        {
          key: "global.invalid_external_target",
          name: "Cible invalide",
          description: "Fixture de validation de cible",
          target: "property",
          parameter_schema: action.parameter_schema,
          active: true,
          executor_key: EXTERNAL_PROPERTY_RESULTS_ACTION_KEY,
        },
        "user",
      ),
    ).rejects.toThrow(/cible global/);

    const input = submission();
    const proposal = await service.proposeBusinessAction(
      {
        action_key: action.key,
        action_version: action.version,
        parameters: serializeExternalPropertyResults(input),
        justification: "Route générique fixture",
        evidence: [],
        target_versions: [],
        idempotency_key: "external-generic-0001",
      },
      "agent",
    );
    expect(proposal.status).toBe("proposed");
    await expect(
      service.reviewBusinessActionProposal(
        proposal.id,
        {
          version: proposal.version,
          action: "modify",
          parameters: {
            context_json: "{}",
            results_json: "[]",
            source_errors_json: "[]",
          },
        },
        "user",
      ),
    ).rejects.toThrow();
  });
});

describe("compatibilité des anciennes contraintes D1", () => {
  it("résout l’exécuteur externe par sa clé métier lorsque executor_key est NULL", async () => {
    await database.db
      .prepare("ALTER TABLE business_actions RENAME TO business_actions_backup")
      .run();
    await database.db
      .prepare(
        `CREATE TABLE business_actions (
          key TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          description TEXT NOT NULL,
          target TEXT NOT NULL,
          parameter_schema_json TEXT NOT NULL,
          version INTEGER NOT NULL,
          active INTEGER NOT NULL,
          executor_key TEXT CHECK (executor_key IS NULL OR executor_key = 'property.add_comment'),
          author TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        )`,
      )
      .run();
    await database.db
      .prepare(
        "INSERT INTO business_actions SELECT * FROM business_actions_backup WHERE key = ?",
      )
      .bind(EXTERNAL_PROPERTY_RESULTS_ACTION_KEY)
      .run();
    const action = await service.getBusinessAction(
      EXTERNAL_PROPERTY_RESULTS_ACTION_KEY,
    );
    expect(action).toMatchObject({
      executor_key: null,
      executor_status: "available",
    });
    await expect(
      service.proposeExternalPropertyResults(submission(), "agent"),
    ).resolves.toMatchObject({ status: "proposed" });
  });
});

describe("exécution externe après double validation", () => {
  it("crée après acceptation puis exécution, conserve les erreurs source et rejoue sans doublon", async () => {
    const input = structuredClone(submission());
    input.context.source_keys.push("barnes");
    input.source_errors = [
      {
        source_key: "barnes",
        kind: "timeout",
        message: "Fixture timeout borné",
        retryable: true,
      },
    ];
    const { proposal, accepted } = await proposeAndAccept(input);
    const executed = await service.executeBusinessActionProposal(
      proposal.id,
      { version: accepted.version },
      "user",
    );
    expect(executed.status).toBe("executed");
    expect(executed.execution_result).toMatchObject({
      imported_count: 1,
      failed_count: 0,
      partial: false,
      source_errors: [{ source_key: "barnes", kind: "timeout" }],
    });
    const properties = await repository.listProperties({
      candidates_only: false,
      destination_limits: [],
      travel_context: "default",
      sort: "updated_desc",
    });
    expect(properties).toHaveLength(2);
    const created = properties.find(
      (property) => property.id !== reference.id,
    )!;
    expect(created).toMatchObject({
      address_label: "Fixture résultat externe",
      price_eur: 600_000,
      surface_m2: 55,
      user_notes: "",
      agent_notes: "",
    });
    expect(created.urls[0]?.url).toBe(input.results[0]!.source.url);
    const createdDetail = await repository.getProperty(created.id);
    expect(createdDetail.listing_observations).toHaveLength(1);
    expect(createdDetail.listing_observations[0]).toMatchObject({
      observed_at: input.results[0]!.source.observed_at,
      price_eur: 600_000,
      surface_m2: 55,
      source: "agencessaintferdinand",
      source_reference: "fixture-ref-001",
      author: "user",
    });

    const replay = await executeExternalPropertyResults(
      database.db,
      repository,
      proposal.id,
      proposal.parameters,
    );
    expect(replay).toMatchObject({
      imported_count: 1,
      results: [{ status: "created", replayed: true }],
    });
    expect(
      await repository.listProperties({
        candidates_only: false,
        destination_limits: [],
        travel_context: "default",
        sort: "updated_desc",
      }),
    ).toHaveLength(2);
    expect(
      (await repository.getProperty(created.id)).listing_observations,
    ).toHaveLength(1);
  });

  it("rattache à la version validée et reconnaît une URL déjà présente", async () => {
    const input = structuredClone(submission());
    input.results[0]!.review_action = "attach";
    input.results[0]!.target_property_id = reference.id;
    input.results[0]!.target_version = reference.version;
    const { proposal, accepted } = await proposeAndAccept(input);
    const executed = await service.executeBusinessActionProposal(
      proposal.id,
      { version: accepted.version },
      "user",
    );
    expect(executed.status).toBe("executed");
    expect(executed.execution_result).toMatchObject({
      results: [{ status: "attached", property_id: reference.id }],
    });
    const attached = await repository.getProperty(reference.id);
    expect(attached.version).toBe(2);
    expect(attached.urls).toHaveLength(1);
    expect(attached.listing_observations).toHaveLength(1);
    expect(attached.listing_observations[0]).toMatchObject({
      observed_at: input.results[0]!.source.observed_at,
      source_reference: "fixture-ref-001",
    });

    const replay = await executeExternalPropertyResults(
      database.db,
      repository,
      proposal.id,
      proposal.parameters,
    );
    expect(replay).toMatchObject({
      results: [{ status: "already_present", property_id: reference.id }],
    });
    expect((await repository.getProperty(reference.id)).version).toBe(2);
    expect(
      (await repository.getProperty(reference.id)).listing_observations,
    ).toHaveLength(1);
  });

  it("signale une création partielle si l’observation échoue après le bien", async () => {
    await database.db
      .prepare(
        `CREATE TRIGGER fail_external_observation
        BEFORE INSERT ON listing_observations
        WHEN NEW.id LIKE 'external-observation:%'
        BEGIN
          SELECT RAISE(FAIL, 'fixture observation failure');
        END`,
      )
      .run();
    const { proposal, accepted } = await proposeAndAccept(submission());
    const executed = await service.executeBusinessActionProposal(
      proposal.id,
      { version: accepted.version },
      "user",
    );
    expect(executed.status).toBe("executed");
    expect(executed.execution_result).toMatchObject({
      partial: true,
      imported_count: 0,
      failed_count: 1,
      write_occurred_count: 1,
      results: [
        {
          status: "failed",
          incomplete: "property_created_observation_failed",
          write_occurred: true,
        },
      ],
    });
    const outcome = (
      executed.execution_result?.results as Array<{ property_id: string }>
    )[0]!;
    const created = await repository.getProperty(outcome.property_id);
    expect(created.urls).toHaveLength(1);
    expect(created.listing_observations).toHaveLength(0);
  });

  it("refuse doublons, valeurs inconnues à créer et versions obsolètes sans écriture", async () => {
    const duplicate = structuredClone(submission());
    duplicate.idempotency_key = "external-duplicate-0001";
    duplicate.results[0]!.possible_duplicate_property_ids = [reference.id];
    const duplicateReview = await proposeAndAccept(duplicate);
    const duplicateResult = await service.executeBusinessActionProposal(
      duplicateReview.proposal.id,
      { version: duplicateReview.accepted.version },
      "user",
    );
    expect(duplicateResult.status).toBe("failed");
    expect(duplicateResult.error_message).toMatch(/revue séparée/);

    const unknown = structuredClone(submission());
    unknown.idempotency_key = "external-unknown-0001";
    unknown.results[0]!.price_eur = null;
    unknown.results[0]!.surface_m2 = null;
    const unknownReview = await proposeAndAccept(unknown);
    const unknownResult = await service.executeBusinessActionProposal(
      unknownReview.proposal.id,
      { version: unknownReview.accepted.version },
      "user",
    );
    expect(unknownResult.status).toBe("failed");
    expect(unknownResult.error_message).toMatch(/requis pour créer/);

    const stale = structuredClone(submission());
    stale.idempotency_key = "external-stale-0001";
    stale.results[0]!.review_action = "attach";
    stale.results[0]!.target_property_id = reference.id;
    stale.results[0]!.target_version = reference.version;
    const staleReview = await proposeAndAccept(stale);
    await repository.updateProperty(
      reference.id,
      propertyUpdateSchema.parse({
        version: reference.version,
        address_label: "Fixture référence modifiée",
      }),
      "user",
    );
    const staleResult = await service.executeBusinessActionProposal(
      staleReview.proposal.id,
      { version: staleReview.accepted.version },
      "user",
    );
    expect(staleResult.status).toBe("failed");
    expect(staleResult.error_message).toMatch(/version du bien cible/);

    const properties = await repository.listProperties({
      candidates_only: false,
      destination_limits: [],
      travel_context: "default",
      sort: "updated_desc",
    });
    expect(properties).toHaveLength(1);
    expect(properties[0]!.price_eur).toBe(500_000);
    expect(properties[0]!.surface_m2).toBe(50);
    expect(properties[0]!.urls).toHaveLength(0);
    expect(
      (await repository.getProperty(reference.id)).listing_observations,
    ).toHaveLength(0);
  });
});

describe("revue externe dans l’interface", () => {
  it("affiche les preuves, erreurs, inconnus et doublons avec un contenu échappé", async () => {
    const input = structuredClone(submission());
    input.context.source_keys.push("barnes");
    input.source_errors = [
      {
        source_key: "barnes",
        kind: "quota",
        message: "Quota fixture atteint",
        retryable: false,
      },
    ];
    input.results[0]!.price_eur = null;
    input.results[0]!.surface_m2 = null;
    input.results[0]!.possible_duplicate_property_ids = [reference.id];
    input.results[0]!.description =
      "Description <img src=x onerror=alert(1)> non fiable";
    const proposal = await service.proposeExternalPropertyResults(
      input,
      "agent",
    );
    const proposedMarkup = renderToStaticMarkup(
      createElement(ProposalCard, {
        proposal,
        actionName: "Revue des résultats externes",
        onChanged: async () => undefined,
      }),
    );
    expect(proposedMarkup).toContain("Enregistrer la modification JSON");
    const accepted = await service.reviewBusinessActionProposal(
      proposal.id,
      { version: proposal.version, action: "accept" },
      "user",
    );
    const markup = renderToStaticMarkup(
      createElement(ProposalCard, {
        proposal: accepted,
        actionName: "Revue des résultats externes",
        onChanged: async () => undefined,
      }),
    );
    expect(markup).toContain("Score de similarité 80/100");
    expect(markup).toContain("Surface et secteur proches de la fixture");
    expect(markup).toContain("Prix inconnu");
    expect(markup).toContain("surface inconnue");
    expect(markup).toContain("Quota fixture atteint");
    expect(markup).toContain("doublon(s)");
    expect(markup).toContain("Importer après validation");
    expect(markup).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(markup).not.toContain("<img src=x");
  });
});
