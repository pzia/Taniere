import { z } from "zod";
import {
  LISTING_SOURCE_DOMAINS,
  normalizeListingSourceDomain,
} from "./listing-source-domains";
import { bedroomStateError, destinationLimitSchema } from "./validation";

export const EXTERNAL_PROPERTY_RESULTS_ACTION_KEY =
  "global.review_external_property_results";

const sourceKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z][a-z0-9_]*$/);
const uuidSchema = z.string().uuid();
const httpsUrlSchema = z
  .string()
  .url()
  .max(2_000)
  .refine((value) => /^https:\/\//i.test(value), "HTTPS requis");
const bedroomStatusSchema = z.enum([
  "confirmed",
  "approximate",
  "disputed",
  "unknown",
]);

const contextSchema = z
  .object({
    reference_property_ids: z.array(uuidSchema).min(1).max(20),
    source_keys: z.array(sourceKeySchema).min(1).max(50),
    max_results_per_source: z.number().int().min(1).max(50).default(10),
    criteria: z
      .object({
        min_price_eur: z.number().int().positive().optional(),
        max_price_eur: z.number().int().positive().optional(),
        min_surface_m2: z.number().positive().finite().optional(),
        max_surface_m2: z.number().positive().finite().optional(),
        min_bedrooms: z.number().int().min(0).max(100).optional(),
        max_bedrooms: z.number().int().min(0).max(100).optional(),
        include_unavailable: z.boolean().default(false),
      })
      .strict()
      .default({ include_unavailable: false }),
    destination_limits: z.array(destinationLimitSchema).max(10).default([]),
  })
  .strict();

const resultSchema = z
  .object({
    address_label: z.string().trim().min(1).max(500),
    price_eur: z.number().int().positive().max(1_000_000_000_000).nullable(),
    surface_m2: z.number().positive().finite().max(1_000_000).nullable(),
    bedrooms: z.number().int().min(0).max(100).nullable(),
    bedrooms_status: bedroomStatusSchema.default("unknown"),
    description: z.string().max(20_000).nullable().default(null),
    status_code: z.string().trim().min(1).max(80).default("to_visit"),
    source: z
      .object({
        key: sourceKeySchema,
        label: z.string().trim().min(1).max(120),
        source_reference: z
          .string()
          .trim()
          .min(1)
          .max(500)
          .nullable()
          .default(null),
        url: httpsUrlSchema,
        observed_at: z.string().datetime(),
        availability: z
          .enum(["unknown", "available", "unavailable", "archived"])
          .default("unknown"),
        extraction_method: z.enum([
          "api",
          "sitemap_jsonld",
          "html",
          "guided",
          "other",
        ]),
        raw_values: z
          .object({
            price: z.string().max(200).nullable(),
            surface: z.string().max(200).nullable(),
            bedrooms: z.string().max(200).nullable(),
          })
          .strict()
          .default({ price: null, surface: null, bedrooms: null }),
      })
      .strict(),
    similarity: z
      .object({
        score: z.number().min(0).max(1),
        justification: z.string().trim().min(1).max(2_000),
        reference_property_ids: z.array(uuidSchema).min(1).max(20),
      })
      .strict(),
    destination_checks: z
      .array(
        z
          .object({
            destination_id: uuidSchema,
            duration_seconds: z.number().int().positive().max(86_400),
            partial: z.boolean().default(false),
            approximate: z.boolean().default(false),
          })
          .strict(),
      )
      .max(10)
      .default([]),
    possible_duplicate_property_ids: z.array(uuidSchema).max(20).default([]),
    review_action: z.enum(["create", "attach"]).default("create"),
    target_property_id: uuidSchema.optional(),
    target_version: z.number().int().positive().optional(),
  })
  .strict()
  .superRefine((result, context) => {
    const bedroomError = bedroomStateError(
      result.bedrooms,
      result.bedrooms_status,
    );
    if (bedroomError) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: bedroomError,
        path: ["bedrooms"],
      });
    }
    if (Date.parse(result.source.observed_at) > Date.now() + 300_000) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "La date d’observation ne peut pas être dans le futur",
        path: ["source", "observed_at"],
      });
    }
    if (result.review_action === "attach") {
      if (!result.target_property_id || !result.target_version) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Un rattachement exige le bien cible et sa version",
          path: ["target_property_id"],
        });
      }
    } else if (result.target_property_id || result.target_version) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Une création n’accepte pas de cible de rattachement",
        path: ["target_property_id"],
      });
    }
  });

const sourceErrorSchema = z
  .object({
    source_key: sourceKeySchema,
    kind: z.enum([
      "timeout",
      "quota",
      "challenge",
      "unavailable",
      "invalid_response",
      "other",
    ]),
    message: z.string().trim().min(1).max(1_000),
    retryable: z.boolean().default(false),
  })
  .strict();

const payloadShape = {
  context: contextSchema,
  results: z.array(resultSchema).min(1).max(50),
  source_errors: z.array(sourceErrorSchema).max(20).default([]),
};

type Payload = {
  context: z.infer<typeof contextSchema>;
  results: Array<z.infer<typeof resultSchema>>;
  source_errors: Array<z.infer<typeof sourceErrorSchema>>;
};

export function normalizeExternalListingUrl(value: string): string {
  const url = new URL(value);
  url.hash = "";
  url.hostname = url.hostname.toLowerCase().replace(/^www\./, "");
  url.pathname = url.pathname.replace(/\/{2,}/g, "/").replace(/\/$/, "") || "/";
  for (const key of [...url.searchParams.keys()]) {
    if (/^utm_/i.test(key) || ["fbclid", "gclid"].includes(key.toLowerCase())) {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();
  return url.toString();
}

function validatePayload(payload: Payload, context: z.RefinementCtx): void {
  const references = new Set(payload.context.reference_property_ids);
  if (references.size !== payload.context.reference_property_ids.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Les biens de référence sont dupliqués",
      path: ["context", "reference_property_ids"],
    });
  }
  const sourceKeys = new Set(payload.context.source_keys);
  if (sourceKeys.size !== payload.context.source_keys.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Les sources sont dupliquées",
      path: ["context", "source_keys"],
    });
  }
  const filterCriteria = payload.context.criteria;
  for (const [minimum, maximum] of [
    [filterCriteria.min_price_eur, filterCriteria.max_price_eur],
    [filterCriteria.min_surface_m2, filterCriteria.max_surface_m2],
    [filterCriteria.min_bedrooms, filterCriteria.max_bedrooms],
  ]) {
    if (minimum !== undefined && maximum !== undefined && minimum > maximum) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Un minimum de critère dépasse son maximum",
        path: ["context", "criteria"],
      });
    }
  }
  const catalog = new Map(
    LISTING_SOURCE_DOMAINS.map((source) => [source.id, source] as const),
  );
  for (const key of payload.context.source_keys) {
    const source = catalog.get(key);
    if (!source) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Source inconnue : ${key}`,
        path: ["context", "source_keys"],
      });
    } else if (
      ["candidate", "discovered", "excluded"].includes(source.status)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Source non activée : ${key} (${source.status})`,
        path: ["context", "source_keys"],
      });
    }
  }
  for (const error of payload.source_errors) {
    if (!sourceKeys.has(error.source_key)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Erreur rattachée à une source hors sélection : ${error.source_key}`,
        path: ["source_errors"],
      });
    }
  }
  const counts = new Map<string, number>();
  const urls = new Map<string, number>();
  const limits = new Map(
    payload.context.destination_limits.map((limit) => [
      limit.destination_id,
      limit.max_seconds,
    ]),
  );
  if (limits.size !== payload.context.destination_limits.length) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Les destinations du contexte sont dupliquées",
      path: ["context", "destination_limits"],
    });
  }
  for (const [index, result] of payload.results.entries()) {
    const path = ["results", index] as const;
    const source = catalog.get(result.source.key);
    if (!sourceKeys.has(result.source.key)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Résultat rattaché à une source hors sélection : ${result.source.key}`,
        path: [...path, "source", "key"],
      });
    }
    if (source) {
      const domain = normalizeListingSourceDomain(result.source.url);
      if (domain !== source.domain) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `L’URL ne correspond pas au domaine de ${result.source.key}`,
          path: [...path, "source", "url"],
        });
      }
      if (
        source.status === "conditional" &&
        result.source.extraction_method !== "guided"
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `La source ${result.source.key} accepte uniquement la recherche guidée`,
          path: [...path, "source", "extraction_method"],
        });
      }
    }
    counts.set(result.source.key, (counts.get(result.source.key) ?? 0) + 1);
    let normalizedUrl: string;
    try {
      normalizedUrl = normalizeExternalListingUrl(result.source.url);
    } catch {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "URL source invalide",
        path: [...path, "source", "url"],
      });
      continue;
    }
    if (urls.has(normalizedUrl)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Deux résultats portent la même URL normalisée",
        path: [...path, "source", "url"],
      });
    }
    urls.set(normalizedUrl, index);
    for (const reference of result.similarity.reference_property_ids) {
      if (!references.has(reference)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Le score cite un bien hors sélection de référence",
          path: [...path, "similarity", "reference_property_ids"],
        });
      }
    }
    if (
      !payload.context.criteria.include_unavailable &&
      ["unavailable", "archived"].includes(result.source.availability)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Une annonce indisponible exige include_unavailable=true",
        path: [...path, "source", "availability"],
      });
    }
    const criteria = payload.context.criteria;
    const numericCriteria = [
      ["price_eur", criteria.min_price_eur, criteria.max_price_eur],
      ["surface_m2", criteria.min_surface_m2, criteria.max_surface_m2],
      ["bedrooms", criteria.min_bedrooms, criteria.max_bedrooms],
    ] as const;
    for (const [key, minimum, maximum] of numericCriteria) {
      if (minimum === undefined && maximum === undefined) continue;
      const value = result[key];
      if (
        value === null ||
        (minimum !== undefined && value < minimum) ||
        (maximum !== undefined && value > maximum)
      ) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `La valeur ${key} ne respecte pas les critères structurés`,
          path: [...path, key],
        });
      }
    }
    const checkIds = new Set<string>();
    for (const check of result.destination_checks) {
      if (checkIds.has(check.destination_id)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Une destination est vérifiée plusieurs fois",
          path: [...path, "destination_checks"],
        });
      }
      checkIds.add(check.destination_id);
      const maximum = limits.get(check.destination_id);
      if (maximum === undefined || check.duration_seconds >= maximum) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Un seuil de destination strict n’est pas respecté",
          path: [...path, "destination_checks"],
        });
      }
    }
    for (const destinationId of limits.keys()) {
      if (!checkIds.has(destinationId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Un seuil de destination est sans durée vérifiable",
          path: [...path, "destination_checks"],
        });
      }
    }
    if (limits.size === 0 && result.destination_checks.length > 0) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          "Des contrôles de destination sont fournis sans seuil dans le contexte",
        path: [...path, "destination_checks"],
      });
    }
    if (
      result.review_action === "attach" &&
      result.target_property_id &&
      !references.has(result.target_property_id)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "La cible du rattachement est hors sélection de référence",
        path: [...path, "target_property_id"],
      });
    }
  }
  for (const [key, count] of counts) {
    if (count > payload.context.max_results_per_source) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Quota dépassé pour ${key} : ${count}/${payload.context.max_results_per_source}`,
        path: ["results"],
      });
    }
  }
}

export const externalPropertyResultsPayloadSchema = z
  .object(payloadShape)
  .strict()
  .superRefine(validatePayload);

export const externalPropertyResultsSubmissionSchema = z
  .object({
    ...payloadShape,
    justification: z.string().trim().min(1).max(2_000),
    idempotency_key: z.string().trim().min(8).max(200),
  })
  .strict()
  .superRefine(validatePayload);

export type ExternalPropertyResultsPayload = z.infer<
  typeof externalPropertyResultsPayloadSchema
>;
export type ExternalPropertyResultsSubmission = z.infer<
  typeof externalPropertyResultsSubmissionSchema
>;
export type ExternalPropertyResult =
  ExternalPropertyResultsPayload["results"][number];

export function serializeExternalPropertyResults(
  payload: ExternalPropertyResultsPayload,
): Record<string, string> {
  return {
    context_json: JSON.stringify(payload.context),
    results_json: JSON.stringify(payload.results),
    source_errors_json: JSON.stringify(payload.source_errors),
  };
}

export function parseExternalPropertyResultsParameters(
  parameters: Record<string, unknown>,
): ExternalPropertyResultsPayload {
  const parse = (key: string): unknown => {
    const value = parameters[key];
    if (typeof value !== "string")
      throw new Error(`${key} doit être une chaîne`);
    return JSON.parse(value) as unknown;
  };
  return externalPropertyResultsPayloadSchema.parse({
    context: parse("context_json"),
    results: parse("results_json"),
    source_errors: parse("source_errors_json"),
  });
}
