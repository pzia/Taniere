import { EXTERNAL_PROPERTY_RESULTS_ACTION_KEY } from "../shared/external-property-results";
import type { ZodTypeAny } from "zod";
import {
  businessActionDefinitionActivationSchema,
  businessActionDefinitionCreateSchema,
  businessActionDefinitionFilterSchema,
  businessActionDefinitionReviewSchema,
  businessActionDefinitionUpdateSchema,
} from "../shared/business-actions";
import type {
  BusinessActionDefinitionActivationInput,
  BusinessActionDefinitionCreateInput,
  BusinessActionDefinitionFilter,
  BusinessActionDefinitionReviewInput,
  BusinessActionDefinitionUpdateInput,
} from "../shared/business-actions";
import type {
  Author,
  BusinessAction,
  BusinessActionDefinitionOperation,
  BusinessActionDefinitionProposal,
} from "../shared/types";
import {
  asNullableString,
  asNumber,
  asString,
  hashText,
  now,
  parseJson,
  stableJson,
} from "./db";
import type { Row } from "./db";
import {
  ConflictError,
  DomainError,
  ForbiddenError,
  ValidationError,
} from "./errors";
import { parseWithSchema } from "./http";
import type { BusinessActionService } from "./business-actions";

export class BusinessActionDefinitionService {
  constructor(
    private readonly db: D1Database,
    private readonly actions: BusinessActionService,
  ) {}

  private assertAgent(author: Author): void {
    if (author !== "agent") {
      throw new ForbiddenError(
        "Seul l’agent peut proposer une définition depuis le MCP",
      );
    }
  }

  private assertUser(author: Author): void {
    if (author !== "user") {
      throw new ForbiddenError(
        "Seul l’utilisateur peut revoir une définition d’action",
      );
    }
  }

  private mapProposal(row: Row): BusinessActionDefinitionProposal {
    return {
      id: asString(row.id),
      operation: asString(
        row.operation,
      ) as BusinessActionDefinitionProposal["operation"],
      action_key: asString(row.action_key),
      action_version:
        row.action_version === null ? null : asNumber(row.action_version),
      definition: parseJson<Record<string, unknown>>(row.definition_json, {}),
      justification: asString(row.justification),
      status: asString(
        row.status,
      ) as BusinessActionDefinitionProposal["status"],
      version: asNumber(row.version),
      proposed_by: asString(row.proposed_by) as Author,
      created_at: asString(row.created_at),
      updated_at: asString(row.updated_at),
      reviewed_by: asNullableString(row.reviewed_by) as Author | null,
      reviewed_at: asNullableString(row.reviewed_at),
      review_note: asNullableString(row.review_note),
      idempotency_key: asString(row.idempotency_key),
    };
  }

  private async proposalRow(id: string): Promise<Row> {
    const row = await this.db
      .prepare(
        "SELECT * FROM business_action_definition_proposals WHERE id = ?",
      )
      .bind(id)
      .first<Row>();
    if (!row) {
      throw new DomainError(
        404,
        "business_action_definition_proposal_not_found",
        "Proposition de définition introuvable",
        { proposal_id: id },
      );
    }
    return row;
  }

  async getBusinessActionDefinitionProposal(
    id: string,
  ): Promise<BusinessActionDefinitionProposal> {
    return this.mapProposal(await this.proposalRow(id));
  }

  private auditStatement(
    proposalId: string,
    actionKey: string,
    actionVersion: number,
    status: string,
    author: Author,
    details: Record<string, unknown>,
    timestamp: string,
  ): D1PreparedStatement {
    return this.db
      .prepare(
        `INSERT INTO business_action_audit (
          id, proposal_id, definition_proposal_id, action_key, action_version,
          status, author, details_json, created_at
        ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        crypto.randomUUID(),
        proposalId,
        actionKey,
        actionVersion,
        status,
        author,
        JSON.stringify(details),
        timestamp,
      );
  }

  private async propose<S extends ZodTypeAny>(
    operation: BusinessActionDefinitionOperation,
    input: unknown,
    schema: S,
    author: Author,
  ): Promise<BusinessActionDefinitionProposal> {
    this.assertAgent(author);
    const valid = parseWithSchema(input, schema) as Record<string, unknown> & {
      key: string;
      justification: string;
      idempotency_key: string;
      version?: number;
    };
    const requestHash = await hashText(stableJson({ operation, input: valid }));
    const existing = await this.db
      .prepare(
        "SELECT * FROM business_action_definition_proposals WHERE idempotency_key = ?",
      )
      .bind(valid.idempotency_key)
      .first<Row>();
    if (existing) {
      if (asString(existing.request_hash) !== requestHash) {
        throw new ConflictError(
          "Clé d’idempotence déjà utilisée avec une autre définition",
        );
      }
      return this.mapProposal(existing);
    }

    const actionVersion = operation === "create" ? null : valid.version!;
    let before: BusinessAction | null = null;
    if (operation === "create") {
      const duplicate = await this.db
        .prepare("SELECT key FROM business_actions WHERE key = ?")
        .bind(valid.key)
        .first<Row>();
      if (duplicate) {
        throw new ConflictError("Cette clé d’action métier existe déjà");
      }
    } else {
      before = await this.actions.getBusinessAction(valid.key);
      this.assertActionVersion(before, actionVersion!);
    }

    const id = crypto.randomUUID();
    const timestamp = now();
    const insert = this.db
      .prepare(
        `INSERT INTO business_action_definition_proposals (
          id, operation, action_key, action_version, definition_json, justification,
          status, version, proposed_by, created_at, updated_at, idempotency_key, request_hash
        ) VALUES (?, ?, ?, ?, ?, ?, 'proposed', 1, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id,
        operation,
        valid.key,
        actionVersion,
        JSON.stringify(valid),
        valid.justification,
        author,
        timestamp,
        timestamp,
        valid.idempotency_key,
        requestHash,
      );
    try {
      await this.db.batch([
        insert,
        this.auditStatement(
          id,
          valid.key,
          actionVersion ?? 1,
          "definition_proposed",
          author,
          { operation, before, after: valid },
          timestamp,
        ),
      ]);
    } catch (error) {
      const concurrent = await this.db
        .prepare(
          "SELECT * FROM business_action_definition_proposals WHERE idempotency_key = ?",
        )
        .bind(valid.idempotency_key)
        .first<Row>();
      if (concurrent) {
        if (asString(concurrent.request_hash) !== requestHash) {
          throw new ConflictError(
            "Clé d’idempotence déjà utilisée avec une autre définition",
          );
        }
        return this.mapProposal(concurrent);
      }
      throw error;
    }
    return this.getBusinessActionDefinitionProposal(id);
  }

  async proposeBusinessActionCreation(
    input: BusinessActionDefinitionCreateInput,
    author: Author,
  ): Promise<BusinessActionDefinitionProposal> {
    return this.propose(
      "create",
      input,
      businessActionDefinitionCreateSchema,
      author,
    );
  }

  async proposeBusinessActionUpdate(
    input: BusinessActionDefinitionUpdateInput,
    author: Author,
  ): Promise<BusinessActionDefinitionProposal> {
    return this.propose(
      "update",
      input,
      businessActionDefinitionUpdateSchema,
      author,
    );
  }

  async proposeBusinessActionActivation(
    input: BusinessActionDefinitionActivationInput,
    author: Author,
  ): Promise<BusinessActionDefinitionProposal> {
    return this.propose(
      "set_active",
      input,
      businessActionDefinitionActivationSchema,
      author,
    );
  }

  async listBusinessActionDefinitionProposals(
    filter: BusinessActionDefinitionFilter = {},
  ): Promise<BusinessActionDefinitionProposal[]> {
    const valid = parseWithSchema(filter, businessActionDefinitionFilterSchema);
    const conditions: string[] = [];
    const bindings: unknown[] = [];
    if (valid.status) {
      conditions.push("status = ?");
      bindings.push(valid.status);
    }
    if (valid.action_key) {
      conditions.push("action_key = ?");
      bindings.push(valid.action_key);
    }
    const result = await this.db
      .prepare(
        `SELECT * FROM business_action_definition_proposals ${
          conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""
        } ORDER BY created_at DESC LIMIT 100`,
      )
      .bind(...bindings)
      .all<Row>();
    return (result.results ?? []).map((row) => this.mapProposal(row));
  }

  private assertActionVersion(action: BusinessAction, version: number): void {
    if (action.version !== version) {
      throw new DomainError(
        409,
        "business_action_version_conflict",
        "La version de l’action métier a changé ; relire le catalogue",
        {
          action_key: action.key,
          expected_version: version,
          actual_version: action.version,
        },
      );
    }
  }

  private assertProposalVersion(
    proposal: BusinessActionDefinitionProposal,
    version: number,
  ): void {
    if (proposal.version !== version) {
      throw new DomainError(
        409,
        "business_action_definition_proposal_version_conflict",
        "La version de la proposition a changé ; la relire avant de continuer",
        {
          proposal_id: proposal.id,
          expected_version: version,
          actual_version: proposal.version,
        },
      );
    }
  }

  private invalidTransition(
    proposal: BusinessActionDefinitionProposal,
  ): DomainError {
    return new DomainError(
      409,
      "business_action_invalid_transition",
      `Transition impossible depuis le statut ${proposal.status}`,
      { proposal_id: proposal.id, status: proposal.status },
    );
  }

  private appliedStatement(
    proposal: BusinessActionDefinitionProposal,
    author: Author,
    reviewNote: string | undefined,
    timestamp: string,
  ): D1PreparedStatement {
    return this.db
      .prepare(
        `UPDATE business_action_definition_proposals
        SET status = 'applied', reviewed_by = ?, reviewed_at = ?, review_note = ?,
          version = version + 1, updated_at = ?
        WHERE id = ? AND version = ? AND status = 'proposed'`,
      )
      .bind(
        author,
        timestamp,
        reviewNote ?? proposal.review_note,
        timestamp,
        proposal.id,
        proposal.version,
      );
  }

  private validateExecutorTarget(
    action: BusinessAction,
    target: BusinessAction["target"],
  ): void {
    const executor =
      action.executor_key ??
      (action.key === "property.enrich_address"
        ? "property.enrich_address"
        : action.key === EXTERNAL_PROPERTY_RESULTS_ACTION_KEY
          ? EXTERNAL_PROPERTY_RESULTS_ACTION_KEY
          : null);
    if (
      (executor === "property.add_comment" ||
        executor === "property.enrich_address") &&
      target !== "property"
    ) {
      throw new ValidationError(
        `L’exécuteur ${executor} exige une cible property`,
      );
    }
    if (
      executor === EXTERNAL_PROPERTY_RESULTS_ACTION_KEY &&
      target !== "global"
    ) {
      throw new ValidationError(
        `L’exécuteur ${executor} exige une cible global`,
      );
    }
  }

  private assertApplied(results: Array<{ meta: { changes?: number } }>): void {
    if (results.some((result) => result.meta.changes !== 1)) {
      throw new ConflictError(
        "La définition ou la proposition a changé pendant la revue",
      );
    }
  }

  private async applyCreate(
    proposal: BusinessActionDefinitionProposal,
    input: BusinessActionDefinitionCreateInput,
    author: Author,
    reviewNote: string | undefined,
  ): Promise<BusinessActionDefinitionProposal> {
    const duplicate = await this.db
      .prepare("SELECT key FROM business_actions WHERE key = ?")
      .bind(input.key)
      .first<Row>();
    if (duplicate) {
      throw new ConflictError("Cette clé d’action métier existe déjà");
    }
    const timestamp = now();
    const after = {
      key: input.key,
      name: input.name,
      description: input.description,
      target: input.target,
      parameter_schema: input.parameter_schema,
      version: 1,
      active: input.active,
      executor_key: null,
      author: proposal.proposed_by,
      created_at: timestamp,
      updated_at: timestamp,
    };
    const results = await this.db.batch([
      this.db
        .prepare(
          `INSERT INTO business_actions (
            key, name, description, target, parameter_schema_json, version, active,
            executor_key, author, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 1, ?, NULL, ?, ?, ?)`,
        )
        .bind(
          input.key,
          input.name,
          input.description,
          input.target,
          JSON.stringify(input.parameter_schema),
          input.active ? 1 : 0,
          proposal.proposed_by,
          timestamp,
          timestamp,
        ),
      this.appliedStatement(proposal, author, reviewNote, timestamp),
      this.auditStatement(
        proposal.id,
        input.key,
        1,
        "definition_applied",
        author,
        { operation: "create", before: null, after },
        timestamp,
      ),
    ]);
    this.assertApplied(results);
    return this.getBusinessActionDefinitionProposal(proposal.id);
  }

  private async applyUpdate(
    proposal: BusinessActionDefinitionProposal,
    input: BusinessActionDefinitionUpdateInput,
    author: Author,
    reviewNote: string | undefined,
  ): Promise<BusinessActionDefinitionProposal> {
    const before = await this.actions.getBusinessAction(input.key);
    this.assertActionVersion(before, input.version);
    this.validateExecutorTarget(before, input.target);
    const timestamp = now();
    const after = {
      ...before,
      name: input.name,
      description: input.description,
      target: input.target,
      parameter_schema: input.parameter_schema,
      active: input.active,
      version: before.version + 1,
      updated_at: timestamp,
    };
    const results = await this.db.batch([
      this.db
        .prepare(
          `UPDATE business_actions SET name = ?, description = ?, target = ?,
            parameter_schema_json = ?, active = ?, version = version + 1, updated_at = ?
          WHERE key = ? AND version = ?`,
        )
        .bind(
          input.name,
          input.description,
          input.target,
          JSON.stringify(input.parameter_schema),
          input.active ? 1 : 0,
          timestamp,
          input.key,
          input.version,
        ),
      this.appliedStatement(proposal, author, reviewNote, timestamp),
      this.auditStatement(
        proposal.id,
        input.key,
        after.version,
        "definition_applied",
        author,
        { operation: "update", before, after },
        timestamp,
      ),
    ]);
    this.assertApplied(results);
    return this.getBusinessActionDefinitionProposal(proposal.id);
  }

  private async applyActivation(
    proposal: BusinessActionDefinitionProposal,
    input: BusinessActionDefinitionActivationInput,
    author: Author,
    reviewNote: string | undefined,
  ): Promise<BusinessActionDefinitionProposal> {
    const before = await this.actions.getBusinessAction(input.key);
    this.assertActionVersion(before, input.version);
    const timestamp = now();
    const after = {
      ...before,
      active: input.active,
      version: before.version + 1,
      updated_at: timestamp,
    };
    const results = await this.db.batch([
      this.db
        .prepare(
          `UPDATE business_actions SET active = ?, version = version + 1, updated_at = ?
          WHERE key = ? AND version = ?`,
        )
        .bind(input.active ? 1 : 0, timestamp, input.key, input.version),
      this.appliedStatement(proposal, author, reviewNote, timestamp),
      this.auditStatement(
        proposal.id,
        input.key,
        after.version,
        "definition_applied",
        author,
        { operation: "set_active", before, after },
        timestamp,
      ),
    ]);
    this.assertApplied(results);
    return this.getBusinessActionDefinitionProposal(proposal.id);
  }

  async reviewBusinessActionDefinitionProposal(
    id: string,
    input: BusinessActionDefinitionReviewInput,
    author: Author,
  ): Promise<BusinessActionDefinitionProposal> {
    this.assertUser(author);
    const valid = parseWithSchema(input, businessActionDefinitionReviewSchema);
    const proposal = await this.getBusinessActionDefinitionProposal(id);
    this.assertProposalVersion(proposal, valid.version);
    if (proposal.status !== "proposed") {
      throw this.invalidTransition(proposal);
    }
    if (valid.action === "reject") {
      const timestamp = now();
      const results = await this.db.batch([
        this.db
          .prepare(
            `UPDATE business_action_definition_proposals
            SET status = 'rejected', reviewed_by = ?, reviewed_at = ?, review_note = ?,
              version = version + 1, updated_at = ?
            WHERE id = ? AND version = ? AND status = 'proposed'`,
          )
          .bind(
            author,
            timestamp,
            valid.review_note ?? proposal.review_note,
            timestamp,
            id,
            proposal.version,
          ),
        this.auditStatement(
          id,
          proposal.action_key,
          proposal.action_version ?? 1,
          "definition_rejected",
          author,
          {
            operation: proposal.operation,
            review_note: valid.review_note ?? null,
          },
          timestamp,
        ),
      ]);
      this.assertApplied(results);
      return this.getBusinessActionDefinitionProposal(id);
    }

    if (proposal.operation === "create") {
      const definition = parseWithSchema(
        proposal.definition,
        businessActionDefinitionCreateSchema,
      );
      return this.applyCreate(proposal, definition, author, valid.review_note);
    }
    if (proposal.operation === "update") {
      const definition = parseWithSchema(
        proposal.definition,
        businessActionDefinitionUpdateSchema,
      );
      return this.applyUpdate(proposal, definition, author, valid.review_note);
    }
    const definition = parseWithSchema(
      proposal.definition,
      businessActionDefinitionActivationSchema,
    );
    return this.applyActivation(
      proposal,
      definition,
      author,
      valid.review_note,
    );
  }
}
