import { z } from "zod";

export const DVF_ALGORITHM_VERSION = "dvf-scoring-v1";
export const DVF_EXTRACTOR_VERSION = "tabular-json-v1";
export const DVF_RESOURCE_CATALOG_VERSION = "2026-10-20-v1";

export const DVF_SCORE_LABELS = {
  distance: "Distance et adresse",
  surface: "Surface",
  rooms: "Pièces",
  recency: "Récence",
  price: "Prix",
  characteristics: "Autres caractéristiques",
} as const;

export type DvfScoreKey = keyof typeof DVF_SCORE_LABELS;

export interface DvfScoringProfile {
  weights: Record<DvfScoreKey, number>;
  include_price: boolean;
  max_distance_m: number;
  period_months: number;
  local_type: 1 | 2;
}

export const DVF_DEFAULT_SCORING_PROFILE: DvfScoringProfile = {
  weights: {
    distance: 40,
    surface: 25,
    rooms: 10,
    recency: 10,
    price: 10,
    characteristics: 5,
  },
  include_price: false,
  max_distance_m: 5_000,
  period_months: 60,
  local_type: 2,
};

const weightSchema = z.number().min(0).max(100);

export const dvfScoringProfileSchema = z
  .object({
    weights: z
      .object({
        distance: weightSchema,
        surface: weightSchema,
        rooms: weightSchema,
        recency: weightSchema,
        price: weightSchema,
        characteristics: weightSchema,
      })
      .strict(),
    include_price: z.boolean(),
    max_distance_m: z.number().int().min(500).max(20_000),
    period_months: z.number().int().min(12).max(60),
    local_type: z.union([z.literal(1), z.literal(2)]),
  })
  .strict()
  .superRefine((profile, context) => {
    const total = Object.values(profile.weights).reduce(
      (sum, weight) => sum + weight,
      0,
    );
    if (total !== 100) {
      context.addIssue({
        code: "custom",
        message: "La somme des six poids doit être égale à 100",
        path: ["weights"],
      });
    }
    const activeTotal = Object.entries(profile.weights).reduce(
      (sum, [key, weight]) =>
        sum + (key === "price" && !profile.include_price ? 0 : weight),
      0,
    );
    if (activeTotal <= 0) {
      context.addIssue({
        code: "custom",
        message: "Au moins un critère actif doit avoir un poids positif",
      });
    }
  });

export const dvfComparablesGetSchema = z
  .object({
    limit: z.number().int().min(3).max(10).optional().default(5),
    profile: dvfScoringProfileSchema
      .optional()
      .default(DVF_DEFAULT_SCORING_PROFILE),
  })
  .strict();

export const dvfComparablesRecomputeSchema = dvfComparablesGetSchema
  .extend({
    version: z.number().int().positive(),
    force_recalc: z.literal(true),
    refresh_extract: z.boolean().optional().default(false),
    idempotency_key: z.string().trim().min(8).max(200),
  })
  .strict();

export interface DvfWarning {
  code: string;
  message: string;
  count?: number;
}

export interface DvfSubscore {
  key: DvfScoreKey;
  label: string;
  score: number;
  weight: number;
  normalized_weight: number;
  points: number;
  detail: string;
}

export interface DvfComparable {
  rank: number;
  score: number;
  subscores: DvfSubscore[];
  id_mutation: string;
  numero_disposition: string;
  date_mutation: string;
  price_eur: number;
  price_observations_eur: number[];
  surface_m2: number | null;
  surface_origin: "surface_reelle_bati" | "unavailable";
  price_per_m2: number | null;
  price_per_m2_rule: string;
  address: string;
  address_variants: string[];
  distance_m: number;
  approximate_distance: true;
  latitude: number;
  longitude: number;
  room_count: number | null;
  lot_count: number;
  resource_id: string;
  delivery: string;
  delivery_title: string;
  source_url: string;
  warnings: DvfWarning[];
}

export interface DvfConfidence {
  score: number;
  level: "low" | "medium" | "high";
  factors: string[];
}

export interface DvfSourceStatus {
  resource_id: string;
  delivery: string | null;
  title: string;
  status: "ok" | "error";
  extract_cache_hit: boolean;
  row_count: number;
  fetched_at: string | null;
  source_url: string;
  error?: string;
}

export type DvfCacheState =
  "miss" | "hit" | "recalculated" | "extract_refreshed" | "idempotent_replay";

export interface DvfComparablesResult {
  property_id: string;
  property_version: number;
  input_hash: string;
  algorithm_version: string;
  extractor_version: string;
  resource_catalog_version: string;
  calculated_at: string;
  extract_refreshed_at: string | null;
  cache_hit: boolean;
  cache_state: DvfCacheState;
  replayed: boolean;
  limit: number;
  profile: DvfScoringProfile;
  comparables: DvfComparable[];
  warnings: DvfWarning[];
  confidence: DvfConfidence;
  sources: DvfSourceStatus[];
  attribution: string;
}

export interface DvfComparablesHistoryEntry {
  id: string;
  property_id: string;
  property_version: number;
  calculated_at: string;
  algorithm_version: string;
  comparable_count: number;
  confidence_level: DvfConfidence["level"];
  cache_state: DvfCacheState;
  author: "user" | "agent";
}

export interface DvfComparablesInput {
  propertyId: string;
  limit: number;
  profile: DvfScoringProfile;
}

export interface DvfRecomputeInput extends DvfComparablesInput {
  version: number;
  refreshExtract: boolean;
  idempotencyKey: string;
}
