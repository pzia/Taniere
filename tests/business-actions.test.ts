import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  BusinessActionCreateInput,
  BusinessActionProposalInput,
} from "../src/shared/business-actions";
import type {
  BusinessParameterSchema,
  PropertyDetail,
} from "../src/shared/types";
import {
  propertyCreateSchema,
  propertyUpdateSchema,
} from "../src/shared/validation";
import { AuthService } from "../src/worker/auth";
import { BusinessActionService } from "../src/worker/business-actions";
import type { Env } from "../src/worker/env";
import { handleApi } from "../src/worker/api";
import { errorResponse } from "../src/worker/http";
import { handleMcp } from "../src/worker/mcp";
import { Repository } from "../src/worker/repository";
import { createTestDatabase, testEnv } from "./helpers";

let database: Awaited<ReturnType<typeof createTestDatabase>>;
let env: Env;
let repository: Repository;
let service: BusinessActionService;

beforeEach(async () => {
  database = await createTestDatabase();
  env = testEnv(database.db);
  repository = new Repository(database.db);
  service = new BusinessActionService(database.db, repository);
});

afterEach(async () => {
  await database?.dispose();
});

const parameterSchema: BusinessParameterSchema = {
  type: "object",
  properties: {
    label: { type: "string", minLength: 2, maxLength: 30 },
  },
  required: ["label"],
  additionalProperties: false,
};

const customAction: BusinessActionCreateInput = {
  key: "custom.notify",
  name: "Notification personnalisée",
  description: "Action de test sans exécuteur",
  target: "global" as const,
  parameter_schema: parameterSchema,
  active: true,
  executor_key: null,
};

async function createProperty(): Promise<PropertyDetail> {
  return repository.createProperty(
    propertyCreateSchema.parse({
      status_code: "to_visit",
      address_label: "Fixture action métier",
      price_eur: 500_000,
      surface_m2: 50,
      bedrooms: null,
      bedrooms_status: "unknown",
    }),
    "user",
  );
}

function proposalInput(
  actionKey: string,
  actionVersion: number,
  idempotencyKey: string,
  overrides: Partial<BusinessActionProposalInput> = {},
): BusinessActionProposalInput {
  return {
    action_key: actionKey,
    action_version: actionVersion,
    parameters: { label: "Bonjour" },
    justification: "Intention documentée pour le test",
    evidence: [{ type: "note", reference: "note-fixture", detail: null }],
    target_versions: [],
    idempotency_key: idempotencyKey,
    ...overrides,
  };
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

async function callApi(request: Request): Promise<Response> {
  try {
    return await handleApi(request, env, repository);
  } catch (error) {
    return errorResponse(error);
  }
}

describe("catalogue et propositions d’actions métiers", () => {
  it("expose une action D1 active par MCP sans outil dynamique ni droit agent d’administration", async () => {
    const created = await service.createBusinessAction(customAction, "user");
    expect(created).toMatchObject({
      key: customAction.key,
      version: 1,
      active: true,
      executor_status: "integration_required",
    });
    const future = await service.createBusinessAction(
      { ...customAction, key: "custom.future", executor_key: "future.notify" },
      "user",
    );
    expect(future.executor_status).toBe("integration_required");
    await expect(
      service.createBusinessAction(
        {
          ...customAction,
          key: "custom.bad_target",
          executor_key: "property.add_comment",
        },
        "user",
      ),
    ).rejects.toThrow(/cible property/);
    await expect(
      service.createBusinessAction(
        { ...customAction, key: "custom.other" },
        "agent",
      ),
    ).rejects.toMatchObject({ status: 403 });

    const auth = new AuthService(database.db, env);
    const secret = (await auth.createAgentKey("business-actions-test")).secret;
    const listed = await mcpCall("list_business_actions", {}, secret);
    const actions = listed.result?.structuredContent?.actions as Array<{
      key: string;
    }>;
    expect(actions.map((action) => action.key)).toContain(customAction.key);

    const toolsResponse = await handleMcp(
      new Request("https://taniere.test/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 2,
          method: "tools/list",
          params: {},
        }),
      }),
      env,
      repository,
    );
    const toolsBody = (await toolsResponse.json()) as {
      result?: { tools?: Array<{ name: string }> };
    };
    const names = toolsBody.result?.tools?.map((tool) => tool.name) ?? [];
    expect(names).toEqual(
      expect.arrayContaining([
        "list_business_actions",
        "propose_business_action",
        "list_business_action_proposals",
      ]),
    );
    expect(names).not.toContain("approve_business_action");
    expect(names).not.toContain("execute_business_action");

    const deactivated = await service.updateBusinessAction(
      created.key,
      { ...customAction, active: false, version: 1 },
      "user",
    );
    expect(deactivated).toMatchObject({ active: false, version: 2 });
    await expect(
      service.proposeBusinessAction(
        proposalInput(created.key, 2, "business-inactive-0001"),
        "agent",
      ),
    ).rejects.toMatchObject({ code: "business_action_inactive" });
    await expect(
      service.proposeBusinessAction(
        proposalInput("missing.action", 1, "business-missing-0001"),
        "agent",
      ),
    ).rejects.toMatchObject({ code: "business_action_not_found" });
  });

  it("propose et liste une intention via les outils MCP statiques", async () => {
    await service.createBusinessAction(customAction, "user");
    const auth = new AuthService(database.db, env);
    const secret = (await auth.createAgentKey("business-proposal-test")).secret;
    const input = proposalInput(
      customAction.key,
      1,
      "business-mcp-proposal-0001",
    );
    const proposed = await mcpCall("propose_business_action", input, secret);
    expect(proposed.result?.isError).toBe(false);
    expect(proposed.result?.structuredContent?.proposal).toMatchObject({
      action_key: customAction.key,
      status: "integration_required",
      proposed_by: "agent",
    });
    const listed = await mcpCall(
      "list_business_action_proposals",
      { action_key: customAction.key },
      secret,
    );
    expect(listed.result?.structuredContent?.proposals).toHaveLength(1);
  });

  it("valide les paramètres, conserve l’idempotence et ne simule pas un exécuteur absent", async () => {
    await service.createBusinessAction(customAction, "user");
    const input = proposalInput(
      customAction.key,
      1,
      "business-idempotency-0001",
    );
    const proposal = await service.proposeBusinessAction(input, "agent");
    expect(proposal).toMatchObject({
      status: "integration_required",
      proposed_by: "agent",
      action_version: 1,
      version: 1,
    });
    expect(proposal.evidence).toHaveLength(1);

    const replay = await service.proposeBusinessAction(input, "agent");
    expect(replay.id).toBe(proposal.id);
    await expect(
      service.proposeBusinessAction(
        proposalInput(customAction.key, 1, "business-idempotency-0001", {
          parameters: { label: "Autre" },
        }),
        "agent",
      ),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.proposeBusinessAction(
        proposalInput(customAction.key, 1, "business-invalid-0001", {
          parameters: { label: "x" },
        }),
        "agent",
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.proposeBusinessAction(
        proposalInput(customAction.key, 1, "business-unknown-param-0001", {
          parameters: { label: "Bonjour", admin: true },
        }),
        "agent",
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      service.createBusinessAction(
        {
          ...customAction,
          key: "custom.unsafe",
          parameter_schema: {
            type: "object",
            properties: { api_key: { type: "string" } },
            required: ["api_key"],
            additionalProperties: false,
          },
        },
        "user",
      ),
    ).rejects.toThrow(/Schéma de paramètres/);
    await expect(
      service.proposeBusinessAction(
        proposalInput(customAction.key, 99, "business-version-0001"),
        "agent",
      ),
    ).rejects.toMatchObject({ code: "business_action_version_conflict" });

    await expect(
      service.reviewBusinessActionProposal(
        proposal.id,
        { version: 1, action: "accept" },
        "user",
      ),
    ).rejects.toMatchObject({ code: "business_action_integration_required" });
    const rejected = await service.reviewBusinessActionProposal(
      proposal.id,
      { version: 1, action: "reject", review_note: "Intention écartée" },
      "user",
    );
    expect(rejected.status).toBe("rejected");
    await expect(
      service.executeBusinessActionProposal(
        proposal.id,
        { version: rejected.version },
        "user",
      ),
    ).rejects.toMatchObject({ code: "business_action_invalid_transition" });
  });

  it("sépare modification, acceptation et exécution utilisateur avec audit", async () => {
    const property = await createProperty();
    const action = await service.getBusinessAction("property.add_comment");
    expect(action.executor_status).toBe("available");
    const input = proposalInput(
      action.key,
      action.version,
      "business-execution-0001",
      {
        parameters: { body: "Commentaire initial" },
        target_versions: [
          {
            target_type: "property",
            target_id: property.id,
            version: property.version,
          },
        ],
      },
    );
    const proposal = await service.proposeBusinessAction(input, "agent");
    expect(proposal.status).toBe("proposed");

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

    const modified = await service.reviewBusinessActionProposal(
      proposal.id,
      {
        version: 1,
        action: "modify",
        parameters: { body: "Commentaire modifié" },
        review_note: "Correction utilisateur",
      },
      "user",
    );
    expect(modified).toMatchObject({ status: "proposed", version: 2 });
    expect((await repository.getProperty(property.id)).comments).toHaveLength(
      0,
    );

    const accepted = await service.reviewBusinessActionProposal(
      proposal.id,
      { version: 2, action: "accept" },
      "user",
    );
    expect(accepted).toMatchObject({ status: "accepted", version: 3 });
    expect((await repository.getProperty(property.id)).comments).toHaveLength(
      0,
    );

    const executed = await service.executeBusinessActionProposal(
      proposal.id,
      { version: 3 },
      "user",
    );
    expect(executed).toMatchObject({
      status: "executed",
      version: 4,
      reviewed_by: "user",
      execution_result: { property_id: property.id, property_version: 2 },
    });
    const detailed = await repository.getProperty(property.id);
    expect(detailed.comments).toHaveLength(1);
    expect(detailed.comments[0]).toMatchObject({
      body: "Commentaire modifié",
      origin: "user",
    });
    const audit = await service.listBusinessActionAudit(proposal.id);
    expect(audit.map((entry) => entry.status)).toEqual(
      expect.arrayContaining(["proposed", "accepted", "executed"]),
    );
    expect(audit.some((entry) => entry.details.modified === true)).toBe(true);

    const replay = await service.proposeBusinessAction(input, "agent");
    expect(replay.id).toBe(proposal.id);
    expect(replay.status).toBe("executed");
    expect((await repository.getProperty(property.id)).comments).toHaveLength(
      1,
    );
  });

  it("marque failed au lieu de réussir avec une cible devenue obsolète", async () => {
    const property = await createProperty();
    const action = await service.getBusinessAction("property.add_comment");
    const proposal = await service.proposeBusinessAction(
      proposalInput(action.key, action.version, "business-failed-0001", {
        parameters: { body: "Ne doit pas être écrit" },
        target_versions: [
          {
            target_type: "property",
            target_id: property.id,
            version: property.version,
          },
        ],
      }),
      "agent",
    );
    const accepted = await service.reviewBusinessActionProposal(
      proposal.id,
      { version: proposal.version, action: "accept" },
      "user",
    );
    await repository.updateProperty(
      property.id,
      propertyUpdateSchema.parse({
        version: property.version,
        address_label: "Fixture modifiée",
      }),
      "user",
    );

    const failed = await service.executeBusinessActionProposal(
      proposal.id,
      { version: accepted.version },
      "user",
    );
    expect(failed.status).toBe("failed");
    expect(failed.error_message).toContain("version");
    expect((await repository.getProperty(property.id)).comments).toHaveLength(
      0,
    );
    expect(
      (await service.listBusinessActionAudit(proposal.id)).map(
        (entry) => entry.status,
      ),
    ).toContain("failed");
  });

  it("exige une session et un CSRF utilisateur sur les routes d’administration", async () => {
    const auth = new AuthService(database.db, env);
    const password = "mot-de-passe-test";
    const session = await auth.setup(
      new Request("https://taniere.test/api/auth/setup", {
        method: "POST",
        headers: { Origin: "https://taniere.test" },
      }),
      password,
      password,
    );
    const cookie = session.headers
      .getSetCookie()
      .map((item) => item.split(";")[0])
      .join("; ");
    const request = (csrf?: string) =>
      new Request("https://taniere.test/api/business-actions", {
        method: "POST",
        headers: {
          Origin: "https://taniere.test",
          Cookie: cookie,
          "Content-Type": "application/json",
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        },
        body: JSON.stringify(customAction),
      });

    const denied = await callApi(request());
    expect(denied.status).toBe(403);
    expect(await denied.json()).toMatchObject({ error: { code: "forbidden" } });
    const allowed = await callApi(request(session.csrfToken));
    expect(allowed.status).toBe(201);
    expect(await allowed.json()).toMatchObject({
      action: { key: customAction.key },
    });
  });
});
