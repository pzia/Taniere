import type { z } from "zod";
import type {
  AddressEnrichmentResult,
  GeocodeResult,
  LocationEvidenceInput,
  LocationPrecision,
} from "../shared/types";
import {
  addressEnrichmentSchema,
  agentLocationSchema,
} from "../shared/validation";
import { asString, hashText, stableJson } from "./db";
import type { Row } from "./db";
import { ConflictError, DomainError, ValidationError } from "./errors";
import { parseWithSchema } from "./http";
import type { Repository } from "./repository";
import type { MobilityProvider } from "./travel";

type AddressEnrichmentInput = z.infer<typeof addressEnrichmentSchema>;
type GeocodePicker = Pick<
  MobilityProvider,
  "searchAddress" | "selectAddress"
> & { readonly source?: string };

interface ResolvedCoordinates {
  latitude: number;
  longitude: number;
  precision: Exclude<LocationPrecision, "manual">;
  source: string;
  sourceReference: string | null;
}

export class AddressEnrichmentService {
  constructor(
    private readonly db: D1Database,
    private readonly repository: Repository,
    private readonly mobility?: GeocodePicker,
  ) {}

  private async replay(
    idempotencyKey: string,
    requestHash: string,
  ): Promise<AddressEnrichmentResult | null> {
    const row = await this.db
      .prepare(
        "SELECT * FROM address_enrichment_proposals WHERE idempotency_key = ?",
      )
      .bind(idempotencyKey)
      .first<Row>();
    if (!row) return null;
    if (asString(row.request_hash) !== requestHash) {
      throw new ConflictError(
        "Clé d’idempotence déjà utilisée avec une autre proposition",
      );
    }
    const locationId = asString(row.location_id);
    const property = await this.repository.getProperty(
      asString(row.property_id),
    );
    if (!property.locations.some((location) => location.id === locationId)) {
      throw new DomainError(
        409,
        "address_enrichment_conflict",
        "La localisation liée à cette proposition est introuvable",
      );
    }
    return { property, location_id: locationId, replayed: true };
  }

  private async resolveCoordinates(
    input: AddressEnrichmentInput,
  ): Promise<ResolvedCoordinates> {
    if (input.latitude !== undefined && input.longitude !== undefined) {
      return {
        latitude: input.latitude,
        longitude: input.longitude,
        precision: input.precision ?? "approximate",
        source: "agent_evidence",
        sourceReference: null,
      };
    }
    if (!this.mobility) {
      throw new DomainError(
        503,
        "prim_not_configured",
        "Fournir les coordonnées ou configurer un fournisseur de géocodage",
      );
    }
    const results: GeocodeResult[] = await this.mobility.searchAddress(
      input.candidate_address,
    );
    const result = this.mobility.selectAddress
      ? this.mobility.selectAddress(results, input.geocode_result_id)
      : results[0];
    if (!result) {
      throw new ValidationError(
        `${this.mobility.source ?? "prim"} n’a retourné aucune coordonnée pour cette adresse`,
      );
    }
    return {
      latitude: result.latitude,
      longitude: result.longitude,
      precision:
        input.precision ??
        (result.precision === "manual" ? "approximate" : result.precision),
      source: this.mobility.source ?? "prim",
      sourceReference: result.source_reference,
    };
  }

  async propose(input: unknown): Promise<AddressEnrichmentResult> {
    const valid = parseWithSchema(input, addressEnrichmentSchema);
    const requestHash = await hashText(stableJson(valid));
    const existing = await this.replay(valid.idempotency_key, requestHash);
    if (existing) return existing;

    const property = await this.repository.getProperty(valid.property_id);
    if (property.version !== valid.version) {
      throw new ConflictError("La version du bien a changé");
    }
    await this.repository.assertLocationEvidence(
      valid.property_id,
      valid.evidence,
    );
    const coordinates = await this.resolveCoordinates(valid);
    const location = parseWithSchema(
      {
        version: valid.version,
        normalized_address: valid.candidate_address,
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
        uncertainty_radius_m: valid.uncertainty_radius_m,
        precision: coordinates.precision,
        source: coordinates.source,
        source_reference: coordinates.sourceReference,
        reason: valid.justification,
        reported_confidence: valid.reported_confidence,
        evidence: valid.evidence,
      },
      agentLocationSchema,
    );
    try {
      const written = await this.repository.addAddressEnrichmentProposal(
        valid.property_id,
        location,
        valid.idempotency_key,
        requestHash,
      );
      return {
        property: written.property,
        location_id: written.locationId,
        replayed: false,
      };
    } catch (error) {
      const concurrent = await this.replay(valid.idempotency_key, requestHash);
      if (concurrent) return concurrent;
      throw error;
    }
  }

  async proposeFromAction(
    target: { targetId: string; version: number },
    parameters: Record<string, unknown>,
    justification: string,
    proposalId: string,
  ): Promise<AddressEnrichmentResult> {
    const references = parameters.evidence_refs;
    if (!Array.isArray(references)) {
      throw new ValidationError("evidence_refs doit être un tableau");
    }
    const evidence: LocationEvidenceInput[] = references.map((value) => {
      if (typeof value !== "string") {
        throw new ValidationError("Chaque référence de preuve doit être texte");
      }
      const match = /^(listing|observation|photo):([0-9a-fA-F-]{36})$/.exec(
        value,
      );
      const reference = match?.[2];
      const type = match?.[1];
      if (
        !reference ||
        !type ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          reference,
        )
      ) {
        throw new ValidationError(
          "Référence attendue : listing:<uuid>, observation:<uuid> ou photo:<uuid>",
        );
      }
      return {
        type: type as LocationEvidenceInput["type"],
        reference,
        detail: null,
      };
    });
    return this.propose({
      property_id: target.targetId,
      version: target.version,
      candidate_address: parameters.candidate_address,
      uncertainty_radius_m: parameters.uncertainty_radius_m,
      reported_confidence: parameters.reported_confidence,
      justification,
      evidence,
      idempotency_key: `action:${proposalId}`,
      latitude: parameters.latitude,
      longitude: parameters.longitude,
      precision: parameters.precision,
    });
  }
}
