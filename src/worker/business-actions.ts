import {
  businessActionCreateSchema,
  businessActionExecuteSchema,
  businessActionProposalFilterSchema,
  businessActionProposalSchema,
  businessActionReviewSchema,
  businessActionUpdateSchema,
  businessParameterError,
  isBusinessParameterSchema,
} from "../shared/business-actions";
import type {
  BusinessActionCreateInput,
  BusinessActionProposalFilter,
  BusinessActionProposalInput,
  BusinessActionReviewInput,
  BusinessActionUpdateInput,
} from "../shared/business-actions";
import type {
  Author,
  BusinessAction,
  BusinessActionAudit,
  BusinessActionExecutorKey,
  BusinessActionProposal,
  BusinessActionStatus,
  BusinessActionTargetVersion,
  BusinessParameterSchema,
} from "../shared/types";
import {
  asBoolean,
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
  NotFoundError,
  ValidationError,
} from "./errors";
import {
  EXTERNAL_PROPERTY_RESULTS_ACTION_KEY,
  externalPropertyResultsSubmissionSchema,
  parseExternalPropertyResultsParameters,
  serializeExternalPropertyResults,
} from "../shared/external-property-results";
import { executeExternalPropertyResults } from "./external-property-results";
import type { AddressEnrichmentService } from "./address-enrichment";
import type { Repository } from "./repository";

interface Transition {
  status: BusinessActionStatus;
  parameters?: Record<string, unknown>;
  executionResult?: Record<string, unknown> | null;
  errorMessage?: string | null;
  reviewNote?: string | null;
}

export class BusinessActionService {
  constructor(
    private readonly db: D1Database,
    private readonly repository?: Repository,
    private readonly addressEnrichment?: AddressEnrichmentService,
  ) {}

  private assertUser(author: Author): void {
    if (author !== "user") {
      throw new ForbiddenError(
        "Seul l’utilisateur peut administrer, approuver ou exécuter une action",
      );
    }
  }

  private effectiveExecutorKey(
    action: Pick<BusinessAction, "key" | "executor_key">,
  ): BusinessActionExecutorKey | null {
    return (
      action.executor_key ??
      (action.key === "property.enrich_address"
        ? "property.enrich_address"
        : action.key === EXTERNAL_PROPERTY_RESULTS_ACTION_KEY
          ? EXTERNAL_PROPERTY_RESULTS_ACTION_KEY
          : null)
    );
  }

  private validateExecutorTarget(
    target: BusinessAction["target"],
    executorKey: BusinessActionExecutorKey | null,
  ): void {
    if (
      (executorKey === "property.add_comment" ||
        executorKey === "property.enrich_address") &&
      target !== "property"
    ) {
      throw new ValidationError(
        `L’exécuteur ${executorKey} exige une cible property`,
      );
    }
    if (
      executorKey === EXTERNAL_PROPERTY_RESULTS_ACTION_KEY &&
      target !== "global"
    ) {
      throw new ValidationError(
        `L’exécuteur ${executorKey} exige une cible global`,
      );
    }
  }

  private executorStatus(
    key: BusinessActionExecutorKey | null,
    target: BusinessAction["target"],
    actionKey?: string,
  ): BusinessAction["executor_status"] {
    const effectiveKey =
      key ??
      (actionKey === "property.enrich_address"
        ? "property.enrich_address"
        : actionKey === EXTERNAL_PROPERTY_RESULTS_ACTION_KEY
          ? EXTERNAL_PROPERTY_RESULTS_ACTION_KEY
          : null);
    const available =
      (target === "property" &&
        this.repository &&
        (effectiveKey === "property.add_comment" ||
          (effectiveKey === "property.enrich_address" &&
            this.addressEnrichment))) ||
      (target === "global" &&
        effectiveKey === EXTERNAL_PROPERTY_RESULTS_ACTION_KEY &&
        this.repository);
    return available ? "available" : "integration_required";
  }

  private mapAction(row: Row): BusinessAction {
    const executorKey = asNullableString(
      row.executor_key,
    ) as BusinessActionExecutorKey | null;
    return {
      key: asString(row.key),
      name: asString(row.name),
      description: asString(row.description),
      target: asString(row.target) as BusinessAction["target"],
      parameter_schema: parseJson<BusinessParameterSchema>(
        row.parameter_schema_json,
        { type: "object", properties: {} },
      ),
      version: asNumber(row.version),
      active: asBoolean(row.active),
      executor_key: executorKey,
      executor_status: this.executorStatus(
        executorKey,
        asString(row.target) as BusinessAction["target"],
        asString(row.key),
      ),
      author: asString(row.author) as Author,
      created_at: asString(row.created_at),
      updated_at: asString(row.updated_at),
    };
  }

  private mapProposal(row: Row): BusinessActionProposal {
    return {
      id: asString(row.id),
      action_key: asString(row.action_key),
      action_version: asNumber(row.action_version),
      parameters: parseJson<Record<string, unknown>>(row.parameters_json, {}),
      justification: asString(row.justification),
      evidence: parseJson(row.evidence_json, []),
      target_versions: parseJson(row.target_versions_json, []),
      status: asString(row.status) as BusinessActionStatus,
      version: asNumber(row.version),
      proposed_by: asString(row.proposed_by) as Author,
      created_at: asString(row.created_at),
      updated_at: asString(row.updated_at),
      reviewed_by: asNullableString(row.reviewed_by) as Author | null,
      reviewed_at: asNullableString(row.reviewed_at),
      review_note: asNullableString(row.review_note),
      idempotency_key: asString(row.idempotency_key),
      execution_result: parseJson<Record<string, unknown> | null>(
        row.execution_result_json,
        null,
      ),
      error_message: asNullableString(row.error_message),
    };
  }

  private async actionRow(key: string): Promise<Row> {
    const row = await this.db
      .prepare("SELECT * FROM business_actions WHERE key = ?")
      .bind(key)
      .first<Row>();
    if (!row) {
      throw new DomainError(
        404,
        "business_action_not_found",
        "Action métier inconnue",
        { action_key: key },
      );
    }
    return row;
  }

  private async proposalRow(id: string): Promise<Row> {
    const row = await this.db
      .prepare("SELECT * FROM business_action_proposals WHERE id = ?")
      .bind(id)
      .first<Row>();
    if (!row) {
      throw new DomainError(
        404,
        "business_action_proposal_not_found",
        "Proposition d’action introuvable",
        { proposal_id: id },
      );
    }
    return row;
  }

  async listBusinessActions(
    includeInactive = false,
  ): Promise<BusinessAction[]> {
    const result = await this.db
      .prepare(
        `SELECT * FROM business_actions ${includeInactive ? "" : "WHERE active = 1"} ORDER BY key`,
      )
      .all<Row>();
    return (result.results ?? []).map((row) => this.mapAction(row));
  }

  async getBusinessAction(key: string): Promise<BusinessAction> {
    return this.mapAction(await this.actionRow(key));
  }

  private async recordAudit(
    proposalId: string | null,
    actionKey: string,
    actionVersion: number,
    status: string,
    author: Author,
    details: Record<string, unknown>,
    timestamp = now(),
  ): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO business_action_audit (
          id, proposal_id, action_key, action_version, status, author, details_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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
      )
      .run();
  }

  async createBusinessAction(
    input: BusinessActionCreateInput,
    author: Author,
  ): Promise<BusinessAction> {
    this.assertUser(author);
    const valid = businessActionCreateSchema.parse(input);
    this.validateExecutorTarget(valid.target, valid.executor_key);
    const timestamp = now();
    try {
      await this.db
        .prepare(
          `INSERT INTO business_actions (
            key, name, description, target, parameter_schema_json, version, active,
            executor_key, author, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
        )
        .bind(
          valid.key,
          valid.name,
          valid.description,
          valid.target,
          JSON.stringify(valid.parameter_schema),
          valid.active ? 1 : 0,
          valid.executor_key,
          author,
          timestamp,
          timestamp,
        )
        .run();
    } catch {
      throw new ConflictError("Cette clé d’action métier existe déjà");
    }
    await this.recordAudit(
      null,
      valid.key,
      1,
      "catalog_created",
      author,
      { target: valid.target },
      timestamp,
    );
    return this.getBusinessAction(valid.key);
  }

  async updateBusinessAction(
    key: string,
    input: BusinessActionUpdateInput,
    author: Author,
  ): Promise<BusinessAction> {
    this.assertUser(author);
    const valid = businessActionUpdateSchema.parse(input);
    this.validateExecutorTarget(valid.target, valid.executor_key);
    if (key !== valid.key) {
      throw new ValidationError("La clé d’une action métier est immuable");
    }
    await this.actionRow(key);
    const timestamp = now();
    const result = await this.db
      .prepare(
        `UPDATE business_actions SET name = ?, description = ?, target = ?,
          parameter_schema_json = ?, active = ?, executor_key = ?, version = version + 1,
          updated_at = ?
        WHERE key = ? AND version = ?`,
      )
      .bind(
        valid.name,
        valid.description,
        valid.target,
        JSON.stringify(valid.parameter_schema),
        valid.active ? 1 : 0,
        valid.executor_key,
        timestamp,
        key,
        valid.version,
      )
      .run();
    if (result.meta.changes !== 1) {
      throw new ConflictError("La version de l’action métier a changé");
    }
    await this.recordAudit(
      null,
      key,
      valid.version + 1,
      "catalog_updated",
      author,
      { active: valid.active },
      timestamp,
    );
    return this.getBusinessAction(key);
  }

  private async currentAction(
    key: string,
    version: number,
  ): Promise<BusinessAction> {
    const action = await this.getBusinessAction(key);
    if (!action.active) {
      throw new DomainError(
        409,
        "business_action_inactive",
        "Action métier inactive",
        { action_key: key },
      );
    }
    if (action.version !== version) {
      throw new DomainError(
        409,
        "business_action_version_conflict",
        "La version de l’action métier a changé ; relire le catalogue",
        {
          action_key: key,
          expected_version: version,
          actual_version: action.version,
        },
      );
    }
    this.validateExecutorTarget(
      action.target,
      this.effectiveExecutorKey(action),
    );
    if (!isBusinessParameterSchema(action.parameter_schema)) {
      throw new DomainError(
        500,
        "business_action_schema_invalid",
        "Le schéma de l’action métier est invalide",
        { action_key: key },
      );
    }
    return action;
  }

  private async actionParameterError(
    action: BusinessAction,
    parameters: Record<string, unknown>,
  ): Promise<string | null> {
    const genericError = businessParameterError(
      action.parameter_schema,
      parameters,
    );
    if (genericError) return genericError;
    if (action.key !== EXTERNAL_PROPERTY_RESULTS_ACTION_KEY) return null;
    let payload: ReturnType<typeof parseExternalPropertyResultsParameters>;
    try {
      payload = parseExternalPropertyResultsParameters(parameters);
    } catch (error) {
      return error instanceof Error
        ? error.message
        : "Paramètres de résultats externes invalides";
    }
    for (const propertyId of payload.context.reference_property_ids) {
      const property = await this.db
        .prepare("SELECT id FROM properties WHERE id = ?")
        .bind(propertyId)
        .first<Row>();
      if (!property) return `Bien de référence introuvable : ${propertyId}`;
    }
    for (const limit of payload.context.destination_limits) {
      const destination = await this.db
        .prepare("SELECT id FROM destinations WHERE id = ? AND active = 1")
        .bind(limit.destination_id)
        .first<Row>();
      if (!destination)
        return `Destination inactive ou introuvable : ${limit.destination_id}`;
    }
    return null;
  }

  private async assertTargets(
    targets: BusinessActionTargetVersion[],
  ): Promise<void> {
    for (const target of targets) {
      const row = await this.db
        .prepare("SELECT version FROM properties WHERE id = ?")
        .bind(target.target_id)
        .first<Row>();
      if (!row) throw new NotFoundError("Bien cible introuvable");
      if (asNumber(row.version) !== target.version) {
        throw new DomainError(
          409,
          "business_action_target_version_conflict",
          "La version d’un objet cible a changé ; relire la proposition",
          {
            target_id: target.target_id,
            expected_version: target.version,
            actual_version: asNumber(row.version),
          },
        );
      }
    }
  }

  private validateTargetCount(
    action: BusinessAction,
    targets: BusinessActionTargetVersion[],
  ): void {
    const expected = action.target === "property" ? 1 : 0;
    if (targets.length !== expected) {
      throw new ValidationError(
        action.target === "property"
          ? "Une action property exige exactement une version de bien cible"
          : "Une action global n’accepte pas de cible property",
      );
    }
  }

  private async replayProposal(
    row: Row,
    requestHash: string,
  ): Promise<BusinessActionProposal> {
    if (asString(row.request_hash) !== requestHash) {
      throw new ConflictError(
        "Clé d’idempotence déjà utilisée avec une autre proposition",
      );
    }
    return this.mapProposal(row);
  }

  async proposeExternalPropertyResults(
    input: unknown,
    author: Author,
  ): Promise<BusinessActionProposal> {
    const valid = externalPropertyResultsSubmissionSchema.parse(input);
    return this.proposeBusinessAction(
      {
        action_key: EXTERNAL_PROPERTY_RESULTS_ACTION_KEY,
        action_version: 1,
        parameters: serializeExternalPropertyResults(valid),
        justification: valid.justification,
        evidence: valid.results.slice(0, 20).map((result) => ({
          type: "listing" as const,
          reference: result.source.key,
          detail:
            `${result.source.url} — score ${result.similarity.score} : ${result.similarity.justification}`.slice(
              0,
              2_000,
            ),
        })),
        target_versions: [],
        idempotency_key: valid.idempotency_key,
      },
      author,
    );
  }

  async proposeBusinessAction(
    input: BusinessActionProposalInput,
    author: Author,
  ): Promise<BusinessActionProposal> {
    const valid = businessActionProposalSchema.parse(input);
    const requestHash = await hashText(stableJson(valid));
    const existing = await this.db
      .prepare(
        "SELECT * FROM business_action_proposals WHERE idempotency_key = ?",
      )
      .bind(valid.idempotency_key)
      .first<Row>();
    if (existing) return this.replayProposal(existing, requestHash);

    const action = await this.currentAction(
      valid.action_key,
      valid.action_version,
    );
    const parameterError = await this.actionParameterError(
      action,
      valid.parameters,
    );
    if (parameterError) {
      throw new ValidationError(parameterError, {
        action_key: action.key,
        action_version: action.version,
      });
    }
    this.validateTargetCount(action, valid.target_versions);
    await this.assertTargets(valid.target_versions);
    const status: BusinessActionStatus =
      this.executorStatus(action.executor_key, action.target, action.key) ===
      "available"
        ? "proposed"
        : "integration_required";
    const id = crypto.randomUUID();
    const timestamp = now();
    try {
      await this.db
        .prepare(
          `INSERT INTO business_action_proposals (
            id, action_key, action_version, parameters_json, justification,
            evidence_json, target_versions_json, status, version, proposed_by,
            created_at, updated_at, idempotency_key, request_hash
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)`,
        )
        .bind(
          id,
          action.key,
          action.version,
          JSON.stringify(valid.parameters),
          valid.justification,
          JSON.stringify(valid.evidence),
          JSON.stringify(valid.target_versions),
          status,
          author,
          timestamp,
          timestamp,
          valid.idempotency_key,
          requestHash,
        )
        .run();
    } catch {
      const concurrent = await this.db
        .prepare(
          "SELECT * FROM business_action_proposals WHERE idempotency_key = ?",
        )
        .bind(valid.idempotency_key)
        .first<Row>();
      if (concurrent) return this.replayProposal(concurrent, requestHash);
      throw new ValidationError(
        "Proposition d’action refusée par les contraintes",
      );
    }
    await this.recordAudit(
      id,
      action.key,
      action.version,
      status,
      author,
      { justification: valid.justification.slice(0, 500) },
      timestamp,
    );
    return this.mapProposal(await this.proposalRow(id));
  }

  async listBusinessActionProposals(
    filter: BusinessActionProposalFilter = {},
  ): Promise<BusinessActionProposal[]> {
    const valid = businessActionProposalFilterSchema.parse(filter);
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
        `SELECT * FROM business_action_proposals ${
          conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""
        } ORDER BY created_at DESC LIMIT 100`,
      )
      .bind(...bindings)
      .all<Row>();
    return (result.results ?? []).map((row) => this.mapProposal(row));
  }

  async getBusinessActionProposal(id: string): Promise<BusinessActionProposal> {
    return this.mapProposal(await this.proposalRow(id));
  }

  private assertProposalVersion(
    proposal: BusinessActionProposal,
    version: number,
  ) {
    if (proposal.version !== version) {
      throw new DomainError(
        409,
        "business_action_proposal_version_conflict",
        "La version de la proposition a changé ; la relire avant de continuer",
        {
          proposal_id: proposal.id,
          expected_version: version,
          actual_version: proposal.version,
        },
      );
    }
  }

  private invalidTransition(proposal: BusinessActionProposal): DomainError {
    return new DomainError(
      409,
      "business_action_invalid_transition",
      `Transition impossible depuis le statut ${proposal.status}`,
      { proposal_id: proposal.id, status: proposal.status },
    );
  }

  private async transition(
    proposal: BusinessActionProposal,
    next: Transition,
    author: Author,
    auditStatus: string,
    details: Record<string, unknown>,
  ): Promise<BusinessActionProposal> {
    const timestamp = now();
    const executionResult =
      next.executionResult === undefined
        ? proposal.execution_result
        : next.executionResult;
    const result = await this.db
      .prepare(
        `UPDATE business_action_proposals SET status = ?, parameters_json = ?,
          execution_result_json = ?, error_message = ?, reviewed_by = ?, reviewed_at = ?,
          review_note = ?, version = version + 1, updated_at = ?
        WHERE id = ? AND version = ?`,
      )
      .bind(
        next.status,
        JSON.stringify(next.parameters ?? proposal.parameters),
        executionResult === null ? null : JSON.stringify(executionResult),
        next.errorMessage === undefined
          ? proposal.error_message
          : next.errorMessage,
        author,
        timestamp,
        next.reviewNote === undefined ? proposal.review_note : next.reviewNote,
        timestamp,
        proposal.id,
        proposal.version,
      )
      .run();
    if (result.meta.changes !== 1) {
      throw new ConflictError("La version de la proposition a changé");
    }
    await this.recordAudit(
      proposal.id,
      proposal.action_key,
      proposal.action_version,
      auditStatus,
      author,
      details,
      timestamp,
    );
    return this.getBusinessActionProposal(proposal.id);
  }

  async reviewBusinessActionProposal(
    id: string,
    input: BusinessActionReviewInput,
    author: Author,
  ): Promise<BusinessActionProposal> {
    this.assertUser(author);
    const valid = businessActionReviewSchema.parse(input);
    const proposal = await this.getBusinessActionProposal(id);
    this.assertProposalVersion(proposal, valid.version);

    if (valid.action === "reject") {
      if (
        !["proposed", "accepted", "integration_required"].includes(
          proposal.status,
        )
      ) {
        throw this.invalidTransition(proposal);
      }
      return this.transition(
        proposal,
        {
          status: "rejected",
          reviewNote: valid.review_note ?? proposal.review_note,
          errorMessage: null,
        },
        author,
        "rejected",
        { review_note: valid.review_note ?? null },
      );
    }

    const action = await this.currentAction(
      proposal.action_key,
      proposal.action_version,
    );
    if (valid.action === "modify") {
      if (proposal.status !== "proposed")
        throw this.invalidTransition(proposal);
      const parameters = valid.parameters!;
      const parameterError = await this.actionParameterError(
        action,
        parameters,
      );
      if (parameterError) throw new ValidationError(parameterError);
      return this.transition(
        proposal,
        {
          status: "proposed",
          parameters,
          reviewNote: valid.review_note ?? proposal.review_note,
          errorMessage: null,
        },
        author,
        "proposed",
        { modified: true },
      );
    }

    if (proposal.status === "integration_required") {
      throw new DomainError(
        409,
        "business_action_integration_required",
        "Cette intention nécessite un exécuteur allowlisté avant acceptation",
        { proposal_id: proposal.id, action_key: action.key },
      );
    }
    if (proposal.status !== "proposed") throw this.invalidTransition(proposal);
    const parameterError = await this.actionParameterError(
      action,
      proposal.parameters,
    );
    if (parameterError) throw new ValidationError(parameterError);
    this.validateTargetCount(action, proposal.target_versions);
    await this.assertTargets(proposal.target_versions);
    return this.transition(
      proposal,
      {
        status: "accepted",
        reviewNote: valid.review_note ?? proposal.review_note,
        errorMessage: null,
      },
      author,
      "accepted",
      { review_note: valid.review_note ?? null },
    );
  }

  async executeBusinessActionProposal(
    id: string,
    input: { version: number },
    author: Author,
  ): Promise<BusinessActionProposal> {
    this.assertUser(author);
    const valid = businessActionExecuteSchema.parse(input);
    const proposal = await this.getBusinessActionProposal(id);
    this.assertProposalVersion(proposal, valid.version);
    if (proposal.status !== "accepted") throw this.invalidTransition(proposal);
    const action = await this.currentAction(
      proposal.action_key,
      proposal.action_version,
    );
    if (
      this.executorStatus(action.executor_key, action.target, action.key) !==
      "available"
    ) {
      return this.transition(
        proposal,
        {
          status: "integration_required",
          errorMessage: "Aucun exécuteur allowlisté disponible",
        },
        author,
        "integration_required",
        { reason: "executor_unavailable" },
      );
    }

    let outcome: Transition;
    let auditStatus: string;
    let auditDetails: Record<string, unknown>;
    try {
      const parameterError = await this.actionParameterError(
        action,
        proposal.parameters,
      );
      if (parameterError) throw new ValidationError(parameterError);
      this.validateTargetCount(action, proposal.target_versions);
      await this.assertTargets(proposal.target_versions);
      const executorKey = this.effectiveExecutorKey(action);
      if (
        executorKey === EXTERNAL_PROPERTY_RESULTS_ACTION_KEY &&
        this.repository
      ) {
        const result = await executeExternalPropertyResults(
          this.db,
          this.repository,
          proposal.id,
          proposal.parameters,
        );
        const failed = result.status === "failed";
        outcome = {
          status: failed ? "failed" : "executed",
          executionResult: result,
          errorMessage: failed
            ? "Tous les résultats externes ont échoué ; aucun faux succès n’est enregistré"
            : null,
        };
        auditStatus = failed ? "failed" : "executed";
        auditDetails = {
          imported_count: result.imported_count,
          failed_count: result.failed_count,
          write_occurred_count: result.write_occurred_count,
          partial: result.partial,
        };
      } else {
        const target = proposal.target_versions[0]!;
        if (executorKey === "property.add_comment" && this.repository) {
          const body = proposal.parameters.body;
          if (typeof body !== "string") {
            throw new ValidationError("Le commentaire doit être une chaîne");
          }
          const updated = await this.repository.addComment(
            target.target_id,
            { body, version: target.version },
            "user",
          );
          outcome = {
            status: "executed",
            executionResult: {
              property_id: target.target_id,
              property_version: updated.version,
            },
            errorMessage: null,
          };
          auditStatus = "executed";
          auditDetails = { property_id: target.target_id };
        } else if (
          executorKey === "property.enrich_address" &&
          this.addressEnrichment
        ) {
          const enriched = await this.addressEnrichment.proposeFromAction(
            { targetId: target.target_id, version: target.version },
            proposal.parameters,
            proposal.justification,
            proposal.id,
          );
          outcome = {
            status: "executed",
            executionResult: {
              property_id: target.target_id,
              property_version: enriched.property.version,
              location_id: enriched.location_id,
              location_status: "proposed",
            },
            errorMessage: null,
          };
          auditStatus = "executed";
          auditDetails = {
            property_id: target.target_id,
            location_id: enriched.location_id,
          };
        } else {
          throw new DomainError(
            409,
            "business_action_integration_required",
            "Exécuteur allowlisté indisponible",
          );
        }
      }
    } catch (error) {
      const message = (
        error instanceof Error ? error.message : "Erreur d’exécution métier"
      ).slice(0, 1000);
      outcome = {
        status: "failed",
        executionResult: null,
        errorMessage: message,
      };
      auditStatus = "failed";
      auditDetails = { error: message };
    }
    return this.transition(
      proposal,
      outcome,
      author,
      auditStatus,
      auditDetails,
    );
  }

  async listBusinessActionAudit(
    proposalId?: string,
    definitionProposalId?: string,
  ): Promise<BusinessActionAudit[]> {
    const conditions: string[] = [];
    const bindings: unknown[] = [];
    if (proposalId) {
      conditions.push("proposal_id = ?");
      bindings.push(proposalId);
    }
    if (definitionProposalId) {
      conditions.push("definition_proposal_id = ?");
      bindings.push(definitionProposalId);
    }
    const result = await this.db
      .prepare(
        `SELECT * FROM business_action_audit ${
          conditions.length ? `WHERE ${conditions.join(" AND ")}` : ""
        } ORDER BY created_at, id LIMIT 200`,
      )
      .bind(...bindings)
      .all<Row>();
    return (result.results ?? []).map((row) => ({
      id: asString(row.id),
      proposal_id: asNullableString(row.proposal_id),
      definition_proposal_id: asNullableString(row.definition_proposal_id),
      action_key: asString(row.action_key),
      action_version: asNumber(row.action_version),
      status: asString(row.status),
      author: asString(row.author) as Author,
      details: parseJson<Record<string, unknown>>(row.details_json, {}),
      created_at: asString(row.created_at),
    }));
  }
}
