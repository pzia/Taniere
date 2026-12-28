import { z } from "zod";
import {
  businessActionCreateSchema,
  businessActionDefinitionFilterSchema,
  businessActionDefinitionReviewSchema,
  businessActionExecuteSchema,
  businessActionProposalFilterSchema,
  businessActionReviewSchema,
  businessActionUpdateSchema,
} from "../shared/business-actions";
import { DEFAULT_TRAVEL_CONTEXT } from "../shared/travel-context";
import {
  dvfComparablesGetSchema,
  dvfComparablesRecomputeSchema,
} from "../shared/dvf-comparables";
import type { PropertyFilters } from "../shared/types";
import {
  commentInputSchema,
  destinationInputSchema,
  destinationUpdateSchema,
  listingObservationSchema,
  listingPhotoDetectionSchema,
  locationReviewSchema,
  mergeProposalInputSchema,
  mergeProposalReviewSchema,
  metadataDefinitionSchema,
  metadataValueSchema,
  photoCreateSchema,
  photoSelectionSchema,
  propertyCreateSchema,
  propertyFiltersSchema,
  propertyUpdateSchema,
  savedFilterInputSchema,
  statusInputSchema,
  urlVerificationSchema,
  userLocationSchema,
} from "../shared/validation";
import { AddressEnrichmentService } from "./address-enrichment";
import { AuthService } from "./auth";
import { BusinessActionDefinitionService } from "./business-action-definitions";
import { BusinessActionService } from "./business-actions";
import { CredentialService } from "./credentials";
import { DvfComparableService, dvfServiceOptions } from "./dvf-comparables";
import { DomainError, NotFoundError, ValidationError } from "./errors";
import { ListingPhotoDetectionService } from "./listing-photo-detection";
import { parseBlockedDomains } from "./network-guard";
import type { Env } from "./env";
import { json, parseWithSchema, readValidated } from "./http";
import type { Repository } from "./repository";
import { createMobilityProvider } from "./mobility";

const numericFilterKeys = [
  "min_price_eur",
  "max_price_eur",
  "min_surface_m2",
  "max_surface_m2",
  "min_bedrooms",
  "max_bedrooms",
  "min_service_rooms",
  "max_service_rooms",
  "min_convertible_rooms",
  "max_convertible_rooms",
  "min_living_room_m2",
  "max_living_room_m2",
  "min_ceiling_height_m",
  "max_ceiling_height_m",
  "building_year_min",
  "building_year_max",
  "building_age_min",
  "building_age_max",
] as const;

function queryJson(value: string | null, label: string): unknown {
  if (value === null) return undefined;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    throw new ValidationError(`Paramètre JSON invalide : ${label}`);
  }
}

function filtersFromQuery(search: URLSearchParams): PropertyFilters {
  const combined = queryJson(search.get("filters"), "filters");
  if (combined !== undefined)
    return parseWithSchema(combined, propertyFiltersSchema);
  const input: Record<string, unknown> = {};
  const candidates = search.get("candidates_only");
  if (candidates !== null) {
    if (candidates !== "true" && candidates !== "false")
      throw new ValidationError("candidates_only doit être true ou false");
    input.candidates_only = candidates === "true";
  }
  for (const key of numericFilterKeys) {
    const value = search.get(key);
    if (value !== null && value !== "") input[key] = Number(value);
  }
  for (const key of [
    "status_code",
    "bedrooms_status",
    "travel_context",
    "sort",
  ] as const) {
    const value = search.get(key);
    if (value !== null) input[key] = value;
  }
  const metadata = queryJson(search.get("metadata"), "metadata");
  if (metadata !== undefined) input.metadata = metadata;
  const limits = queryJson(
    search.get("destination_limits"),
    "destination_limits",
  );
  if (limits !== undefined) input.destination_limits = limits;
  return parseWithSchema(input, propertyFiltersSchema);
}

function method(request: Request, ...allowed: string[]): void {
  if (!allowed.includes(request.method))
    throw new DomainError(
      405,
      "method_not_allowed",
      `Méthodes acceptées : ${allowed.join(", ")}`,
    );
}

function segments(request: Request): string[] {
  return new URL(request.url).pathname
    .split("/")
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        throw new ValidationError("Chemin URL invalide");
      }
    });
}

function uuid(value: string | undefined): string {
  return parseWithSchema(value, z.string().uuid());
}

export async function handleApi(
  request: Request,
  env: Env,
  repository: Repository,
): Promise<Response> {
  const auth = new AuthService(env.DB, env);
  const addressEnrichment = new AddressEnrichmentService(
    env.DB,
    repository,
    createMobilityProvider(env, repository),
  );
  const businessActions = new BusinessActionService(
    env.DB,
    repository,
    addressEnrichment,
  );
  const businessActionDefinitions = new BusinessActionDefinitionService(
    env.DB,
    businessActions,
  );
  const listingPhotoDetections = new ListingPhotoDetectionService(
    env.DB,
    repository,
    {
      blockedDomains: parseBlockedDomains(env.LISTING_PHOTO_BLOCKED_DOMAINS),
    },
  );
  const dvfComparables = new DvfComparableService(
    env.DB,
    repository,
    dvfServiceOptions(env),
  );
  const parts = segments(request);
  const path = `/${parts.join("/")}`;

  if (path === "/api/auth/status") {
    method(request, "GET");
    return json({ setupRequired: await auth.isSetupRequired() });
  }
  if (path === "/api/auth/setup") {
    method(request, "POST");
    const input = await readValidated(
      request,
      z
        .object({
          password: z.string().min(12).max(200),
          confirmPassword: z.string().min(12).max(200),
        })
        .strict(),
    );
    const session = await auth.setup(
      request,
      input.password,
      input.confirmPassword,
    );
    return json(
      { authenticated: true, csrfToken: session.csrfToken },
      201,
      session.headers,
    );
  }
  if (path === "/api/auth/login") {
    method(request, "POST");
    const { password } = await readValidated(
      request,
      z.object({ password: z.string().min(1).max(200) }).strict(),
    );
    const session = await auth.login(request, password);
    return json(
      { authenticated: true, csrfToken: session.csrfToken },
      200,
      session.headers,
    );
  }

  const session = await auth.session(request);
  if (request.method !== "GET" && request.method !== "HEAD")
    await auth.requireCsrf(request, session);

  if (path === "/api/auth/session") {
    method(request, "GET");
    return json({
      authenticated: true,
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt,
    });
  }
  if (path === "/api/auth/logout") {
    method(request, "POST");
    return json({ authenticated: false }, 200, await auth.logout(request));
  }
  if (path === "/api/integrations/prim") {
    const credentials = new CredentialService(env.DB, env);
    if (request.method === "GET") {
      return json({
        configured: await credentials.hasPrimApiKey(),
        walkVerified: env.PRIM_WALK_VERIFIED === "true",
      });
    }
    method(request, "POST");
    const { apiKey } = await readValidated(
      request,
      z.object({ apiKey: z.string().trim().min(1).max(500) }).strict(),
    );
    await credentials.setPrimApiKey(apiKey);
    return json({ configured: true });
  }
  if (path === "/api/properties") {
    if (request.method === "GET")
      return json({
        properties: await repository.listProperties(
          filtersFromQuery(new URL(request.url).searchParams),
        ),
      });
    method(request, "POST");
    const input = await readValidated(request, propertyCreateSchema);
    return json(
      { property: await repository.createProperty(input, "user") },
      201,
    );
  }
  if (parts[1] === "properties" && parts[2]) {
    const propertyId = uuid(parts[2]);
    if (parts.length === 3) {
      if (request.method === "GET")
        return json({ property: await repository.getProperty(propertyId) });
      method(request, "PATCH");
      const input = await readValidated(request, propertyUpdateSchema);
      return json({
        property: await repository.updateProperty(propertyId, input, "user"),
      });
    }
    const action = parts[3];
    if (action === "comments" && parts.length === 4) {
      method(request, "POST");
      const input = await readValidated(request, commentInputSchema);
      return json(
        { property: await repository.addComment(propertyId, input, "user") },
        201,
      );
    }
    if (action === "comments" && parts.length === 5) {
      method(request, "PATCH");
      const input = await readValidated(request, commentInputSchema);
      return json({
        property: await repository.updateComment(
          parts[4] ?? "",
          propertyId,
          input,
        ),
      });
    }
    if (action === "metadata" && parts.length === 4) {
      if (request.method === "GET") {
        const property = await repository.getProperty(propertyId);
        return json({ metadata: property.metadata });
      }
      method(request, "POST", "PATCH");
      const input = await readValidated(request, metadataValueSchema);
      return json({
        property: await repository.setMetadata(propertyId, input, "user"),
      });
    }
    if (action === "locations" && parts.length === 4) {
      if (request.method === "GET")
        return json({ locations: await repository.listLocations(propertyId) });
      method(request, "POST");
      const input = await readValidated(request, userLocationSchema);
      return json(
        { property: await repository.addLocation(propertyId, input, "user") },
        201,
      );
    }
    if (action === "comparables" && parts.length === 4) {
      method(request, "GET");
      const query = new URL(request.url).searchParams;
      const input = parseWithSchema(
        {
          limit: query.has("limit") ? Number(query.get("limit")) : undefined,
          profile: queryJson(query.get("profile"), "profile"),
        },
        dvfComparablesGetSchema,
      );
      const result = await dvfComparables.get({ propertyId, ...input }, "user");
      return json({
        result,
        history: await dvfComparables.listHistory(propertyId),
      });
    }
    if (
      action === "comparables" &&
      parts[4] === "recompute" &&
      parts.length === 5
    ) {
      method(request, "POST");
      const input = await readValidated(request, dvfComparablesRecomputeSchema);
      const result = await dvfComparables.recompute(
        {
          propertyId,
          limit: input.limit,
          profile: input.profile,
          version: input.version,
          refreshExtract: input.refresh_extract,
          idempotencyKey: input.idempotency_key,
        },
        "user",
      );
      return json({
        result,
        history: await dvfComparables.listHistory(propertyId),
      });
    }
    if (action === "photo-detections" && parts.length === 4) {
      method(request, "POST");
      const input = await readValidated(
        request,
        listingPhotoDetectionSchema.omit({ id: true }),
      );
      const detection = await listingPhotoDetections.detect(
        { ...input, id: propertyId },
        "user",
      );
      return json({ detection }, detection.replayed ? 200 : 201);
    }
    if (action === "photos" && parts.length === 4) {
      if (request.method === "GET") {
        const property = await repository.getProperty(propertyId);
        return json({ photos: property.photos });
      }
      method(request, "POST");
      const input = await readValidated(request, photoCreateSchema);
      return json(
        { property: await repository.addPhoto(propertyId, input) },
        201,
      );
    }
    if (action === "photo-selection" && parts.length === 4) {
      method(request, "PATCH");
      const input = await readValidated(request, photoSelectionSchema);
      return json({
        property: await repository.selectPhoto(propertyId, input),
      });
    }
    if (action === "listing-observations" && parts.length === 4) {
      if (request.method === "GET") {
        const property = await repository.getProperty(propertyId);
        return json({ observations: property.listing_observations });
      }
      method(request, "POST");
      const input = await readValidated(request, listingObservationSchema);
      return json(
        {
          property: await repository.addListingObservation(
            propertyId,
            input,
            "user",
          ),
        },
        201,
      );
    }
  }
  if (path === "/api/business-actions") {
    if (request.method === "GET") {
      return json({ actions: await businessActions.listBusinessActions(true) });
    }
    method(request, "POST");
    return json(
      {
        action: await businessActions.createBusinessAction(
          await readValidated(request, businessActionCreateSchema),
          "user",
        ),
      },
      201,
    );
  }
  if (parts[1] === "business-actions" && parts[2] && parts.length === 3) {
    method(request, "PATCH");
    return json({
      action: await businessActions.updateBusinessAction(
        parts[2],
        await readValidated(request, businessActionUpdateSchema),
        "user",
      ),
    });
  }
  if (path === "/api/business-action-definition-proposals") {
    method(request, "GET");
    const query = new URL(request.url).searchParams;
    const filter = parseWithSchema(
      {
        status: query.get("status") ?? undefined,
        action_key: query.get("action_key") ?? undefined,
      },
      businessActionDefinitionFilterSchema,
    );
    return json({
      proposals:
        await businessActionDefinitions.listBusinessActionDefinitionProposals(
          filter,
        ),
    });
  }
  if (
    parts[1] === "business-action-definition-proposals" &&
    parts[2] &&
    parts[3] === "review" &&
    parts.length === 4
  ) {
    method(request, "POST");
    return json({
      proposal:
        await businessActionDefinitions.reviewBusinessActionDefinitionProposal(
          uuid(parts[2]),
          await readValidated(request, businessActionDefinitionReviewSchema),
          "user",
        ),
    });
  }
  if (path === "/api/business-action-proposals") {
    method(request, "GET");
    const query = new URL(request.url).searchParams;
    const filter = parseWithSchema(
      {
        status: query.get("status") ?? undefined,
        action_key: query.get("action_key") ?? undefined,
      },
      businessActionProposalFilterSchema,
    );
    return json({
      proposals: await businessActions.listBusinessActionProposals(filter),
    });
  }
  if (
    parts[1] === "business-action-proposals" &&
    parts[2] &&
    parts[3] === "review" &&
    parts.length === 4
  ) {
    method(request, "POST", "PATCH");
    return json({
      proposal: await businessActions.reviewBusinessActionProposal(
        uuid(parts[2]),
        await readValidated(request, businessActionReviewSchema),
        "user",
      ),
    });
  }
  if (
    parts[1] === "business-action-proposals" &&
    parts[2] &&
    parts[3] === "execute" &&
    parts.length === 4
  ) {
    method(request, "POST");
    const proposal = await businessActions.executeBusinessActionProposal(
      uuid(parts[2]),
      await readValidated(request, businessActionExecuteSchema),
      "user",
    );
    return json(
      { proposal },
      proposal.status === "executed"
        ? 200
        : proposal.status === "failed"
          ? 502
          : 409,
    );
  }
  if (path === "/api/business-action-audit") {
    method(request, "GET");
    const query = new URL(request.url).searchParams;
    const proposalId = query.get("proposal_id");
    const definitionProposalId = query.get("definition_proposal_id");
    return json({
      audit: await businessActions.listBusinessActionAudit(
        proposalId ? uuid(proposalId) : undefined,
        definitionProposalId ? uuid(definitionProposalId) : undefined,
      ),
    });
  }
  if (path === "/api/statuses") {
    if (request.method === "GET")
      return json({ statuses: await repository.listStatuses() });
    method(request, "POST");
    return json(
      {
        statuses: await repository.createStatus(
          await readValidated(request, statusInputSchema),
        ),
      },
      201,
    );
  }
  if (parts[1] === "statuses" && parts[2] && parts.length === 3) {
    method(request, "PATCH");
    return json({
      statuses: await repository.updateStatus(
        parts[2],
        await readValidated(request, statusInputSchema),
      ),
    });
  }
  if (path === "/api/metadata-definitions") {
    if (request.method === "GET")
      return json({ definitions: await repository.listMetadataDefinitions() });
    method(request, "POST");
    return json(
      {
        definitions: await repository.createMetadataDefinition(
          await readValidated(request, metadataDefinitionSchema),
          "user",
        ),
      },
      201,
    );
  }
  if (parts[1] === "metadata-definitions" && parts[2] && parts.length === 3) {
    method(request, "PATCH");
    return json({
      definitions: await repository.updateMetadataDefinition(
        parts[2],
        await readValidated(request, metadataDefinitionSchema),
      ),
    });
  }
  if (path === "/api/destinations") {
    if (request.method === "GET")
      return json({ destinations: await repository.listDestinations() });
    method(request, "POST");
    const input = await readValidated(request, destinationInputSchema);
    return json(
      {
        destination: await repository.createDestination(
          input,
          Number(env.MAX_ACTIVE_DESTINATIONS) || 10,
        ),
      },
      201,
    );
  }
  if (parts[1] === "destinations" && parts[2] && parts.length === 3) {
    method(request, "PATCH");
    const input = await readValidated(request, destinationUpdateSchema);
    return json({
      destination: await repository.updateDestination(
        parts[2],
        input,
        Number(env.MAX_ACTIVE_DESTINATIONS) || 10,
      ),
    });
  }
  if (path === "/api/saved-filters") {
    if (request.method === "GET")
      return json({ filters: await repository.listSavedFilters() });
    method(request, "POST");
    return json(
      {
        filter: await repository.saveFilter(
          await readValidated(request, savedFilterInputSchema),
        ),
      },
      201,
    );
  }
  if (parts[1] === "saved-filters" && parts[2] && parts.length === 3) {
    method(request, "PATCH");
    return json({
      filter: await repository.saveFilter(
        await readValidated(request, savedFilterInputSchema),
        parts[2],
      ),
    });
  }
  if (
    parts[1] === "property-locations" &&
    parts[2] &&
    parts[3] === "review" &&
    parts.length === 4
  ) {
    method(request, "POST");
    return json({
      property: await repository.reviewLocation(
        parts[2],
        await readValidated(request, locationReviewSchema),
      ),
    });
  }
  if (
    parts[1] === "property-urls" &&
    parts[2] &&
    parts[3] === "verify" &&
    parts.length === 4
  ) {
    method(request, "POST");
    return json({
      property: await repository.verifyPropertyUrl(
        parts[2],
        await readValidated(request, urlVerificationSchema),
      ),
    });
  }
  if (path === "/api/merge-proposals") {
    if (request.method === "GET") {
      const propertyId = new URL(request.url).searchParams.get("property_id");
      return json({
        proposals: await repository.listMergeProposals(
          propertyId ? uuid(propertyId) : undefined,
        ),
      });
    }
    method(request, "POST");
    return json(
      {
        proposal: await repository.proposeMerge(
          await readValidated(request, mergeProposalInputSchema),
          "user",
        ),
      },
      201,
    );
  }
  if (
    parts[1] === "merge-proposals" &&
    parts[2] &&
    parts[3] === "review" &&
    parts.length === 4
  ) {
    method(request, "POST", "PATCH");
    return json({
      property: await repository.reviewMergeProposal(
        parts[2],
        await readValidated(request, mergeProposalReviewSchema),
      ),
    });
  }
  if (path === "/api/travel-times/recompute") {
    method(request, "POST");
    const { context_key: contextKey } = await readValidated(
      request,
      z
        .object({
          context_key: z
            .string()
            .regex(/^[a-zA-Z0-9_-]+$/)
            .max(80)
            .optional()
            .default(DEFAULT_TRAVEL_CONTEXT),
        })
        .strict(),
    );
    return json({ jobs: await repository.recomputeTravel(contextKey) }, 202);
  }
  if (path === "/api/travel-jobs") {
    method(request, "GET");
    return json({ jobs: await repository.listTravelJobs() });
  }
  if (path === "/api/geocode/search") {
    method(request, "GET");
    const query = new URL(request.url).searchParams.get("q") ?? "";
    return json({
      results: await createMobilityProvider(env, repository).searchAddress(
        query,
      ),
    });
  }
  if (path === "/api/agent-keys") {
    if (request.method === "GET")
      return json({ keys: await auth.listAgentKeys() });
    method(request, "POST");
    const { label } = await readValidated(
      request,
      z.object({ label: z.string().trim().min(1).max(80) }).strict(),
    );
    return json(await auth.createAgentKey(label), 201);
  }
  if (path === "/api/agent-keys/revoke") {
    method(request, "POST");
    const { label } = await readValidated(
      request,
      z.object({ label: z.string().trim().min(1).max(80) }).strict(),
    );
    await auth.revokeAgentKey(label);
    return json({ revoked: true });
  }
  throw new NotFoundError("Route API introuvable");
}
