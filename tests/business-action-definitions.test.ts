import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DefinitionProposalCard } from "../src/components/BusinessActionsPanel";
import type {
  BusinessActionCreateInput,
  BusinessActionDefinitionCreateInput,
} from "../src/shared/business-actions";
import type { BusinessParameterSchema } from "../src/shared/types";
import { AuthService } from "../src/worker/auth";
import { BusinessActionDefinitionService } from "../src/worker/business-action-definitions";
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
let actions: BusinessActionService;
let definitions: BusinessActionDefinitionService;

beforeEach(async () => {
  database = await createTestDatabase();
  env = testEnv(database.db);
  repository = new Repository(database.db);
  actions = new BusinessActionService(database.db, repository);
  definitions = new BusinessActionDefinitionService(database.db, actions);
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

const creation = {
  key: "custom.defined",
  name: "Action définie par agent",
  description: "Définition de test sans exécuteur",
  target: "global" as const,
  parameter_schema: parameterSchema,
  active: true,
  justification: "Besoin métier documenté pour le test",
  idempotency_key: "definition-create-0001",
};

const directAction: BusinessActionCreateInput = {
  key: "custom.versioned",
  name: "Action versionnée",
  description: "Action directe pour tester les conflits",
  target: "global",
  parameter_schema: parameterSchema,
  active: true,
  executor_key: "future.notify",
};

async function mcpCall(
  name: string,
  args: Record<string, unknown>,
  secret: string,
  method = "tools/call",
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
        method,
        params: method === "tools/call" ? { name, arguments: args } : {},
      }),
    }),
    env,
    repository,
  );
  return (await response.json()) as {
    result?: {
      structuredContent?: Record<string, unknown>;
      tools?: Array<{ name: string }>;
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

async function userSession(auth: AuthService) {
  const password = "mot-de-passe-test";
  const session = await auth.setup(
    new Request("https://taniere.test/api/auth/setup", {
      method: "POST",
      headers: { Origin: "https://taniere.test" },
    }),
    password,
    password,
  );
  return {
    csrfToken: session.csrfToken,
    cookie: session.headers
      .getSetCookie()
      .map((item) => item.split(";")[0])
      .join("; "),
  };
}

describe("propositions de définitions d’actions métiers", () => {
  it("ne crée rien avant la revue utilisateur et applique ensuite la définition auditée", async () => {
    const auth = new AuthService(database.db, env);
    const secret = (await auth.createAgentKey("definition-create-test")).secret;
    const proposed = await mcpCall(
      "propose_business_action_creation",
      creation,
      secret,
    );
    expect(proposed.result?.isError).toBe(false);
    const proposal = proposed.result?.structuredContent?.proposal as {
      id: string;
      status: string;
      operation: string;
      proposed_by: string;
      version: number;
    };
    expect(proposal).toMatchObject({
      status: "proposed",
      operation: "create",
      proposed_by: "agent",
      version: 1,
    });
    expect(
      (await actions.listBusinessActions(true)).some(
        (action) => action.key === creation.key,
      ),
    ).toBe(false);

    const replay = await mcpCall(
      "propose_business_action_creation",
      creation,
      secret,
    );
    expect(replay.result?.structuredContent?.proposal).toMatchObject({
      id: proposal.id,
    });
    await expect(
      definitions.proposeBusinessActionCreation(
        { ...creation, name: "Corps différent" },
        "agent",
      ),
    ).rejects.toMatchObject({ status: 409 });

    const listed = await mcpCall(
      "list_business_action_definition_proposals",
      {},
      secret,
    );
    expect(listed.result?.structuredContent?.proposals).toHaveLength(1);
    const tools = await mcpCall("", {}, secret, "tools/list");
    const names = tools.result?.tools?.map((tool) => tool.name) ?? [];
    expect(names).toEqual(
      expect.arrayContaining([
        "propose_business_action_creation",
        "propose_business_action_update",
        "propose_business_action_activation",
        "list_business_action_definition_proposals",
      ]),
    );
    expect(names).not.toContain("approve_business_action_definition");
    expect(names).not.toContain("execute_business_action_definition");

    await expect(
      definitions.reviewBusinessActionDefinitionProposal(
        proposal.id,
        { version: 1, action: "accept" },
        "agent",
      ),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      definitions.reviewBusinessActionDefinitionProposal(
        proposal.id,
        { version: 99, action: "accept" },
        "user",
      ),
    ).rejects.toMatchObject({
      code: "business_action_definition_proposal_version_conflict",
    });

    const session = await userSession(auth);
    const reviewRequest = (csrf = false) =>
      new Request(
        `https://taniere.test/api/business-action-definition-proposals/${proposal.id}/review`,
        {
          method: "POST",
          headers: {
            Origin: "https://taniere.test",
            Cookie: session.cookie,
            "Content-Type": "application/json",
            ...(csrf ? { "X-CSRF-Token": session.csrfToken } : {}),
          },
          body: JSON.stringify({ version: 1, action: "accept" }),
        },
      );
    expect((await callApi(reviewRequest())).status).toBe(403);
    const reviewed = await callApi(reviewRequest(true));
    expect(reviewed.status).toBe(200);
    expect(await reviewed.json()).toMatchObject({
      proposal: {
        id: proposal.id,
        status: "applied",
        version: 2,
        reviewed_by: "user",
      },
    });

    const created = await actions.getBusinessAction(creation.key);
    expect(created).toMatchObject({
      key: creation.key,
      version: 1,
      active: true,
      executor_key: null,
      executor_status: "integration_required",
      author: "agent",
    });
    const visible = await mcpCall("list_business_actions", {}, secret);
    expect(visible.result?.structuredContent?.actions).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: creation.key })]),
    );
    const audit = await actions.listBusinessActionAudit(undefined, proposal.id);
    expect(audit.map((entry) => entry.status)).toEqual(
      expect.arrayContaining(["definition_proposed", "definition_applied"]),
    );
    const applied = audit.find(
      (entry) => entry.status === "definition_applied",
    );
    expect(applied?.details.before).toBeNull();
    expect(applied?.details.after).toMatchObject({ key: creation.key });
  });

  it("respecte les versions, préserve l’exécuteur et trace les valeurs avant/après", async () => {
    await actions.createBusinessAction(directAction, "user");
    const update = await definitions.proposeBusinessActionUpdate(
      {
        ...creation,
        key: directAction.key,
        name: "Nom modifié par revue",
        version: 1,
        idempotency_key: "definition-update-0001",
      },
      "agent",
    );
    expect((await actions.getBusinessAction(directAction.key)).version).toBe(1);
    await definitions.reviewBusinessActionDefinitionProposal(
      update.id,
      { version: 1, action: "accept" },
      "user",
    );
    const updated = await actions.getBusinessAction(directAction.key);
    expect(updated).toMatchObject({
      name: "Nom modifié par revue",
      version: 2,
      executor_key: "future.notify",
    });

    const activation = await definitions.proposeBusinessActionActivation(
      {
        key: directAction.key,
        version: 2,
        active: false,
        justification: "Désactivation documentée",
        idempotency_key: "definition-activation-0001",
      },
      "agent",
    );
    await definitions.reviewBusinessActionDefinitionProposal(
      activation.id,
      { version: 1, action: "accept" },
      "user",
    );
    expect(await actions.getBusinessAction(directAction.key)).toMatchObject({
      active: false,
      version: 3,
      executor_key: "future.notify",
    });

    const stale = await definitions.proposeBusinessActionActivation(
      {
        key: directAction.key,
        version: 3,
        active: true,
        justification: "Réactivation à confirmer",
        idempotency_key: "stale-stale-stale",
      },
      "agent",
    );
    await actions.updateBusinessAction(
      directAction.key,
      {
        ...directAction,
        name: "Modification directe concurrente",
        version: 3,
      },
      "user",
    );
    await expect(
      definitions.reviewBusinessActionDefinitionProposal(
        stale.id,
        { version: 1, action: "accept" },
        "user",
      ),
    ).rejects.toMatchObject({ code: "business_action_version_conflict" });
    expect(
      (await definitions.getBusinessActionDefinitionProposal(stale.id)).status,
    ).toBe("proposed");

    const audit = await actions.listBusinessActionAudit(undefined, update.id);
    const applied = audit.find(
      (entry) => entry.status === "definition_applied",
    );
    expect(applied?.details.before).toMatchObject({ version: 1 });
    expect(applied?.details.after).toMatchObject({
      version: 2,
      executor_key: "future.notify",
    });
  });

  it("refuse executors, clés inconnues, code, URL et schémas à secret", async () => {
    await expect(
      definitions.proposeBusinessActionCreation(
        {
          ...creation,
          executor_key: "property.add_comment",
        } as BusinessActionDefinitionCreateInput,
        "agent",
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      definitions.proposeBusinessActionCreation(
        {
          ...creation,
          execution_url: "https://invalid.example/execute",
        } as BusinessActionDefinitionCreateInput,
        "agent",
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      definitions.proposeBusinessActionCreation(
        {
          ...creation,
          script: "process.env",
        } as BusinessActionDefinitionCreateInput,
        "agent",
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      definitions.proposeBusinessActionCreation(
        {
          ...creation,
          parameter_schema: {
            type: "object",
            properties: { api_key: { type: "string" } },
            required: ["api_key"],
            additionalProperties: false,
          },
        },
        "agent",
      ),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      definitions.proposeBusinessActionCreation(creation, "user"),
    ).rejects.toMatchObject({ status: 403 });
    await expect(
      definitions.proposeBusinessActionUpdate(
        { ...creation, key: "missing.action", version: 1 },
        "agent",
      ),
    ).rejects.toMatchObject({ code: "business_action_not_found" });
  });

  it("refuse une définition sans l’appliquer et expose une revue UI sans exécution", async () => {
    const proposal = await definitions.proposeBusinessActionCreation(
      { ...creation, idempotency_key: "reject-reject-reject" },
      "agent",
    );
    const markup = renderToStaticMarkup(
      createElement(DefinitionProposalCard, {
        proposal,
        onChanged: async () => undefined,
      }),
    );
    expect(markup).toContain("Appliquer la définition");
    expect(markup).toContain("Refuser");
    expect(markup).not.toContain("Exécuter");
    expect(markup).toContain(creation.key);

    const rejected = await definitions.reviewBusinessActionDefinitionProposal(
      proposal.id,
      { version: 1, action: "reject", review_note: "Besoin non retenu" },
      "user",
    );
    expect(rejected).toMatchObject({
      status: "rejected",
      version: 2,
      review_note: "Besoin non retenu",
    });
    expect(
      (await actions.listBusinessActions(true)).some(
        (action) => action.key === creation.key,
      ),
    ).toBe(false);
    await expect(
      definitions.reviewBusinessActionDefinitionProposal(
        proposal.id,
        { version: 2, action: "accept" },
        "user",
      ),
    ).rejects.toMatchObject({ code: "business_action_invalid_transition" });
  });
});
