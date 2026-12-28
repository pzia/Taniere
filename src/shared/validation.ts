import { z } from "zod";
import { DEFAULT_TRAVEL_CONTEXT } from "./travel-context";
import type { BedroomStatus } from "./types";

const optionalText = (max: number) => z.string().max(max).nullable().optional();
const optionalPositive = () =>
  z.number().positive().finite().nullable().optional();
const optionalYear = () =>
  z.number().int().min(1000).max(3000).nullable().optional();
const optionalRoomCount = () =>
  z.number().int().min(0).max(100).nullable().optional();
const bedroomStatusSchema = z.enum([
  "confirmed",
  "approximate",
  "disputed",
  "unknown",
]);
const httpUrlSchema = z
  .string()
  .url()
  .max(2_000)
  .refine(
    (url) => /^https?:\/\//i.test(url),
    "Seules les URL HTTP(S) sont acceptées",
  );
const httpUrlsSchema = z.array(httpUrlSchema).max(20);

export function bedroomStateError(
  bedrooms: number | null | undefined,
  status: BedroomStatus,
): string | null {
  if (status === "unknown" && bedrooms !== null && bedrooms !== undefined) {
    return "Un nombre de chambres inconnu doit rester null, jamais converti en zéro";
  }
  if (
    (status === "confirmed" || status === "approximate") &&
    (bedrooms === null || bedrooms === undefined)
  ) {
    return `Le statut ${status} exige un nombre de chambres renseigné`;
  }
  return null;
}

function addBedroomIssue(
  value: { bedrooms?: number | null; bedrooms_status?: BedroomStatus },
  context: z.RefinementCtx,
): void {
  if (!value.bedrooms_status) return;
  const message = bedroomStateError(value.bedrooms, value.bedrooms_status);
  if (message)
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message,
      path: ["bedrooms"],
    });
}

const propertyCreateBaseSchema = z
  .object({
    status_code: z.string().trim().min(1).max(80),
    address_label: z.string().trim().min(1).max(500),
    price_eur: z.number().int().positive().max(1_000_000_000_000),
    surface_m2: z.number().positive().finite().max(1_000_000),
    bedrooms: z
      .number()
      .int()
      .min(0)
      .max(100)
      .nullable()
      .optional()
      .default(null),
    bedrooms_status: bedroomStatusSchema.optional().default("unknown"),
    service_rooms: optionalRoomCount(),
    convertible_rooms: optionalRoomCount(),
    living_room_m2: optionalPositive(),
    ceiling_height_m: optionalPositive(),
    building_year: optionalYear(),
    description: optionalText(20_000),
    user_notes: z.string().max(10_000).optional().default(""),
    agent_notes: z.string().max(10_000).optional().default(""),
    urls: httpUrlsSchema.optional().default([]),
  })
  .strict();

const propertyUpdateBaseSchema = z
  .object({
    version: z.number().int().positive(),
    status_code: z.string().trim().min(1).max(80).optional(),
    address_label: z.string().trim().min(1).max(500).optional(),
    price_eur: z.number().int().positive().max(1_000_000_000_000).optional(),
    surface_m2: z.number().positive().finite().max(1_000_000).optional(),
    bedrooms: z.number().int().min(0).max(100).nullable().optional(),
    bedrooms_status: bedroomStatusSchema.optional(),
    service_rooms: optionalRoomCount(),
    convertible_rooms: optionalRoomCount(),
    living_room_m2: optionalPositive(),
    ceiling_height_m: optionalPositive(),
    building_year: optionalYear(),
    description: optionalText(20_000),
    user_notes: z.string().max(10_000).optional(),
    agent_notes: z.string().max(10_000).optional(),
    urls: httpUrlsSchema.optional(),
  })
  .strict();

function addUpdatedBedroomIssue(
  value: { bedrooms?: number | null; bedrooms_status?: BedroomStatus },
  context: z.RefinementCtx,
): void {
  if (value.bedrooms !== undefined && value.bedrooms_status)
    addBedroomIssue(value, context);
}

export const propertyCreateSchema =
  propertyCreateBaseSchema.superRefine(addBedroomIssue);
export const propertyUpdateSchema = propertyUpdateBaseSchema.superRefine(
  addUpdatedBedroomIssue,
);
export const agentPropertyCreateSchema = propertyCreateBaseSchema
  .omit({ user_notes: true, agent_notes: true })
  .extend({
    bedrooms_status: bedroomStatusSchema,
    idempotency_key: z.string().trim().min(8).max(200),
  })
  .superRefine(addBedroomIssue);
export const agentPropertyUpdateSchema = propertyUpdateBaseSchema
  .omit({ user_notes: true, agent_notes: true })
  .superRefine(addUpdatedBedroomIssue);

export const agentNotesSchema = z
  .object({
    version: z.number().int().positive(),
    agent_notes: z.string().max(10_000),
  })
  .strict();

export const destinationLimitSchema = z
  .object({
    destination_id: z.string().uuid(),
    max_seconds: z.number().int().min(60).max(86_400),
  })
  .strict();

export const propertyFiltersSchema = z
  .object({
    candidates_only: z.boolean().optional().default(true),
    status_code: z.string().trim().min(1).max(80).optional(),
    min_price_eur: z.number().int().positive().optional(),
    max_price_eur: z.number().int().positive().optional(),
    min_surface_m2: z.number().positive().optional(),
    max_surface_m2: z.number().positive().optional(),
    min_bedrooms: z.number().int().min(0).optional(),
    max_bedrooms: z.number().int().min(0).optional(),
    bedrooms_status: bedroomStatusSchema.optional(),
    min_service_rooms: z.number().int().min(0).optional(),
    max_service_rooms: z.number().int().min(0).optional(),
    min_convertible_rooms: z.number().int().min(0).optional(),
    max_convertible_rooms: z.number().int().min(0).optional(),
    min_living_room_m2: z.number().positive().optional(),
    max_living_room_m2: z.number().positive().optional(),
    min_ceiling_height_m: z.number().positive().optional(),
    max_ceiling_height_m: z.number().positive().optional(),
    building_year_min: z.number().int().min(1000).max(3000).optional(),
    building_year_max: z.number().int().min(1000).max(3000).optional(),
    building_age_min: z.number().int().min(0).optional(),
    building_age_max: z.number().int().min(0).optional(),
    metadata: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .optional(),
    destination_limits: z
      .array(destinationLimitSchema)
      .max(10)
      .optional()
      .default([]),
    travel_context: z
      .string()
      .trim()
      .min(1)
      .max(80)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional()
      .default(DEFAULT_TRAVEL_CONTEXT),
    sort: z
      .enum([
        "updated_desc",
        "price_asc",
        "price_desc",
        "surface_desc",
        "numeric_id_asc",
      ])
      .optional()
      .default("updated_desc"),
  })
  .strict()
  .superRefine((value, context) => {
    const keys = value.destination_limits.map((limit) => limit.destination_id);
    if (new Set(keys).size !== keys.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Une destination ne peut être incluse qu’une seule fois",
        path: ["destination_limits"],
      });
    }
    const ranges: Array<
      [string, string, number | undefined, number | undefined]
    > = [
      ["price_eur", "prix", value.min_price_eur, value.max_price_eur],
      ["surface_m2", "surface", value.min_surface_m2, value.max_surface_m2],
      ["bedrooms", "chambres", value.min_bedrooms, value.max_bedrooms],
      [
        "service_rooms",
        "chambres de service",
        value.min_service_rooms,
        value.max_service_rooms,
      ],
      [
        "convertible_rooms",
        "pièces convertibles",
        value.min_convertible_rooms,
        value.max_convertible_rooms,
      ],
      [
        "living_room_m2",
        "salon",
        value.min_living_room_m2,
        value.max_living_room_m2,
      ],
      [
        "ceiling_height_m",
        "hauteur",
        value.min_ceiling_height_m,
        value.max_ceiling_height_m,
      ],
      [
        "building_year",
        "année",
        value.building_year_min,
        value.building_year_max,
      ],
      ["building_age", "âge", value.building_age_min, value.building_age_max],
    ];
    for (const [field, label, min, max] of ranges) {
      if (min !== undefined && max !== undefined && min > max) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Le minimum de ${label} dépasse le maximum`,
          path: [field],
        });
      }
    }
  });

export const locationEvidenceInputSchema = z
  .object({
    type: z.enum(["listing", "observation", "photo"]),
    reference: z.string().uuid(),
    detail: z.string().trim().max(2000).nullable().optional().default(null),
  })
  .strict();

function evidenceArraySchema(minimum: number) {
  return z
    .array(locationEvidenceInputSchema)
    .min(minimum)
    .max(20)
    .superRefine((evidence, context) => {
      const keys = evidence.map((item) => `${item.type}:${item.reference}`);
      if (new Set(keys).size !== keys.length) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: "Chaque preuve ne peut être associée qu’une seule fois",
          path: ["evidence"],
        });
      }
    });
}

const photoUrlSchema = z
  .string()
  .trim()
  .max(1000)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        url.protocol === "https:" && url.username === "" && url.password === ""
      );
    } catch {
      return false;
    }
  }, "Une URL HTTPS sans identifiant intégré est requise");

export const photoInputSchema = z
  .object({
    url_id: z.string().uuid().nullable().optional().default(null),
    detection_id: z.string().uuid().nullable().optional(),
    url: photoUrlSchema,
    caption: z.string().trim().min(1).max(500),
    position: z.number().int().min(0).max(1000).optional().default(0),
  })
  .strict();

export const photoCreateSchema = photoInputSchema.extend({
  version: z.number().int().positive(),
});

export const agentPhotoCreateSchema = photoCreateSchema.extend({
  id: z.string().uuid(),
  set_as_cover: z.boolean().optional().default(false),
  idempotency_key: z.string().trim().min(8).max(200),
});

export const photoSelectionSchema = z
  .object({
    photo_id: z.string().uuid(),
    version: z.number().int().positive(),
  })
  .strict();

export const agentPhotoSelectionSchema = photoSelectionSchema.extend({
  id: z.string().uuid(),
});

export const listingPhotoDetectionSchema = z
  .object({
    id: z.string().uuid(),
    url: photoUrlSchema,
    url_id: z.string().uuid().nullable().optional().default(null),
    max_urls: z.number().int().min(1).max(50).optional().default(20),
    idempotency_key: z.string().trim().min(8).max(200),
  })
  .strict();

export const locationInputSchema = z
  .object({
    normalized_address: z.string().trim().min(1).max(500),
    latitude: z.number().min(-90).max(90).finite(),
    longitude: z.number().min(-180).max(180).finite(),
    uncertainty_radius_m: z
      .number()
      .int()
      .min(0)
      .max(10_000_000)
      .nullable()
      .optional(),
    precision: z.enum(["approximate", "interpolated", "rooftop", "manual"]),
    source: z.string().trim().min(1).max(80),
    source_reference: z.string().trim().max(500).nullable().optional(),
    reason: z.string().trim().min(1).max(1000),
    reported_confidence: z
      .number()
      .min(0)
      .max(1)
      .finite()
      .nullable()
      .optional(),
    evidence: evidenceArraySchema(0).optional().default([]),
    validated_confidence: z
      .number()
      .min(0)
      .max(1)
      .finite()
      .nullable()
      .optional(),
    verified_by_user: z.boolean().optional().default(false),
  })
  .strict();

export const userLocationSchema = locationInputSchema.extend({
  version: z.number().int().positive(),
});
export const agentLocationSchema = locationInputSchema
  .omit({ validated_confidence: true, verified_by_user: true })
  .extend({
    version: z.number().int().positive(),
    uncertainty_radius_m: z
      .number()
      .int()
      .positive()
      .max(10_000_000)
      .nullable()
      .optional(),
  });

export const locationReviewSchema = z
  .object({
    version: z.number().int().positive(),
    action: z.enum(["accept", "reject", "modify"]),
    uncertainty_radius_m: z
      .number()
      .int()
      .min(0)
      .max(10_000_000)
      .nullable()
      .optional(),
    validated_confidence: z
      .number()
      .min(0)
      .max(1)
      .finite()
      .nullable()
      .optional(),
    verified_by_user: z.boolean().optional().default(false),
    normalized_address: z.string().trim().min(1).max(500).optional(),
    latitude: z.number().min(-90).max(90).finite().optional(),
    longitude: z.number().min(-180).max(180).finite().optional(),
    precision: z
      .enum(["approximate", "interpolated", "rooftop", "manual"])
      .optional(),
    source_reference: z.string().trim().max(500).nullable().optional(),
    reason: z.string().trim().min(1).max(1000).optional(),
    reported_confidence: z
      .number()
      .min(0)
      .max(1)
      .finite()
      .nullable()
      .optional(),
    review_note: z.string().trim().max(1000).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.latitude === undefined) !== (value.longitude === undefined)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Latitude et longitude doivent être corrigées ensemble",
        path: ["latitude"],
      });
    }
  });

export const addressEnrichmentSchema = z
  .object({
    property_id: z.string().uuid(),
    version: z.number().int().positive(),
    candidate_address: z.string().trim().min(3).max(500),
    uncertainty_radius_m: z.number().int().positive().max(10_000_000),
    reported_confidence: z.number().min(0).max(1).finite(),
    justification: z.string().trim().min(1).max(1000),
    evidence: evidenceArraySchema(1),
    idempotency_key: z.string().trim().min(8).max(200),
    latitude: z.number().min(-90).max(90).finite().optional(),
    longitude: z.number().min(-180).max(180).finite().optional(),
    precision: z.enum(["approximate", "interpolated", "rooftop"]).optional(),
    geocode_result_id: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if ((value.latitude === undefined) !== (value.longitude === undefined)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Latitude et longitude doivent être fournies ensemble",
        path: ["latitude"],
      });
    }
  });

export const destinationInputBaseSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    address_label: z.string().trim().min(1).max(500),
    latitude: z.number().min(-90).max(90).finite().nullable().optional(),
    longitude: z.number().min(-180).max(180).finite().nullable().optional(),
    active: z.boolean().optional().default(true),
  })
  .strict();

function validateDestinationCoordinates(
  value: { latitude?: number | null; longitude?: number | null },
  context: z.RefinementCtx,
): void {
  if ((value.latitude == null) !== (value.longitude == null)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Latitude et longitude doivent être renseignées ensemble",
      path: ["latitude"],
    });
  }
}

export const destinationInputSchema = destinationInputBaseSchema.superRefine(
  validateDestinationCoordinates,
);
export const destinationUpdateSchema = destinationInputBaseSchema
  .extend({ version: z.number().int().positive() })
  .superRefine(validateDestinationCoordinates);

export const metadataDefinitionSchema = z
  .object({
    key: z
      .string()
      .regex(
        /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/,
        "Clé attendue : domaine.champ",
      ),
    value_type: z.enum(["text", "number", "boolean", "date", "enum"]),
    unit: z.string().trim().max(40).nullable().optional(),
    filterable: z.boolean().optional().default(false),
    state: z
      .enum(["proposed", "active", "rejected"])
      .optional()
      .default("active"),
    enum_values: z
      .array(z.string().trim().min(1).max(200))
      .min(1)
      .max(100)
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.value_type === "enum" && !value.enum_values?.length) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Une énumération exige ses valeurs",
        path: ["enum_values"],
      });
    }
    if (value.value_type !== "enum" && value.enum_values) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "enum_values est réservé au type enum",
        path: ["enum_values"],
      });
    }
  });

export const metadataValueSchema = z
  .object({
    definition_key: z.string().min(1),
    value: z.union([z.string(), z.number(), z.boolean()]),
    source: z.string().trim().min(1).max(80),
    confidence: z.number().min(0).max(1).finite().nullable().optional(),
    version: z.number().int().positive(),
  })
  .strict();

export const listingObservationSchema = z
  .object({
    url: httpUrlSchema,
    version: z.number().int().positive(),
    observed_at: z.string().datetime().optional(),
    price_eur: z
      .number()
      .int()
      .positive()
      .max(1_000_000_000_000)
      .nullable()
      .optional(),
    surface_m2: z
      .number()
      .positive()
      .finite()
      .max(1_000_000)
      .nullable()
      .optional(),
    bedrooms: z
      .number()
      .int()
      .min(0)
      .max(100)
      .nullable()
      .optional()
      .default(null),
    bedrooms_status: bedroomStatusSchema.optional().default("unknown"),
    service_rooms: optionalRoomCount(),
    convertible_rooms: optionalRoomCount(),
    living_room_m2: optionalPositive(),
    source: z.string().trim().min(1).max(80),
    source_reference: z.string().trim().max(500).nullable().optional(),
    confidence: z.number().min(0).max(1).finite().nullable().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    addBedroomIssue(value, context);
    const observed = [
      value.price_eur,
      value.surface_m2,
      value.bedrooms,
      value.service_rooms,
      value.convertible_rooms,
      value.living_room_m2,
    ];
    if (observed.every((item) => item === null || item === undefined)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Au moins une valeur observée est requise",
        path: ["price_eur"],
      });
    }
  });

export const urlVerificationSchema = z
  .object({
    version: z.number().int().positive(),
    link_status: z.enum([
      "unknown",
      "active",
      "broken",
      "expired",
      "redirected",
    ]),
    availability: z.enum(["unknown", "available", "unavailable", "archived"]),
    verified_at: z.string().datetime().optional(),
  })
  .strict();

export const mergeProposalInputSchema = z
  .object({
    source_property_id: z.string().uuid(),
    target_property_id: z.string().uuid(),
    source_version: z.number().int().positive(),
    target_version: z.number().int().positive(),
    reason: z.string().trim().min(1).max(2000),
  })
  .strict()
  .refine(
    (value) => value.source_property_id !== value.target_property_id,
    "Une fiche ne peut pas être son propre doublon",
  );

export const mergeProposalReviewSchema = z
  .object({
    action: z.enum(["accept", "reject"]),
    source_version: z.number().int().positive(),
    target_version: z.number().int().positive(),
    review_note: z.string().trim().max(1000).optional(),
  })
  .strict();

export const savedFilterInputSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    filters: propertyFiltersSchema,
  })
  .strict();

export const statusInputSchema = z
  .object({
    code: z.string().regex(/^[a-z][a-z0-9_]{0,79}$/),
    label: z.string().trim().min(1).max(80),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    sort_order: z.number().int().min(0).max(10_000),
    is_candidate: z.boolean(),
    active: z.boolean().optional().default(true),
  })
  .strict();

export const commentInputSchema = z
  .object({
    body: z.string().trim().min(1).max(10_000),
    version: z.number().int().positive(),
  })
  .strict();

export function destinationNameKey(name: string): string {
  return name
    .trim()
    .normalize("NFKC")
    .replace(/ß/gi, "ss")
    .toLowerCase()
    .normalize("NFKC");
}

export function validateMetadataValue(
  type: string,
  value: string | number | boolean,
  enumValues: string[] | null,
): boolean {
  switch (type) {
    case "text":
      return typeof value === "string" && value.length <= 10_000;
    case "number":
      return typeof value === "number" && Number.isFinite(value);
    case "boolean":
      return typeof value === "boolean";
    case "date":
      return (
        typeof value === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(value) &&
        !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
      );
    case "enum":
      return typeof value === "string" && Boolean(enumValues?.includes(value));
    default:
      return false;
  }
}
