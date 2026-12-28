import { z } from "zod";
import type { BusinessParameterField, BusinessParameterSchema } from "./types";

const actionKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/);
const scalarTypes = ["string", "number", "integer", "boolean"] as const;
const fieldTypes = [...scalarTypes, "array"] as const;
const dangerousKeys = new Set(["__proto__", "prototype", "constructor"]);
const forbiddenParameterPattern =
  /(?:^|_)(?:api[_-]?key|apikey|token|secret|password|passwd|cookie|authorization|auth|code|script|execution_?url|executor|permissions?)(?:$|_)/i;

function forbiddenParameterKey(key: string): boolean {
  return dangerousKeys.has(key) || forbiddenParameterPattern.test(key);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: string[],
): boolean {
  return Object.keys(value).every(
    (key) => allowed.includes(key) && !dangerousKeys.has(key),
  );
}

function isNonNegativeInteger(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    Number.isSafeInteger(value)
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isScalarForType(type: string, value: unknown): boolean {
  switch (type) {
    case "string":
      return typeof value === "string";
    case "number":
      return isFiniteNumber(value);
    case "integer":
      return isFiniteNumber(value) && Number.isInteger(value);
    case "boolean":
      return typeof value === "boolean";
    default:
      return false;
  }
}

function validField(field: unknown): field is BusinessParameterField {
  if (
    !isRecord(field) ||
    !hasOnlyKeys(field, [
      "type",
      "description",
      "enum",
      "minLength",
      "maxLength",
      "pattern",
      "minimum",
      "maximum",
      "exclusiveMinimum",
      "exclusiveMaximum",
      "minItems",
      "maxItems",
      "items",
    ])
  ) {
    return false;
  }
  const type = field.type;
  if (typeof type !== "string" || !fieldTypes.includes(type as never)) {
    return false;
  }
  if (
    field.description !== undefined &&
    typeof field.description !== "string"
  ) {
    return false;
  }
  for (const key of ["minLength", "maxLength", "minItems", "maxItems"]) {
    if (field[key] !== undefined && !isNonNegativeInteger(field[key])) {
      return false;
    }
  }
  for (const key of [
    "minimum",
    "maximum",
    "exclusiveMinimum",
    "exclusiveMaximum",
  ]) {
    if (field[key] !== undefined && !isFiniteNumber(field[key])) return false;
  }
  if (
    field.minLength !== undefined &&
    field.maxLength !== undefined &&
    (field.minLength as number) > (field.maxLength as number)
  ) {
    return false;
  }
  if (
    field.minItems !== undefined &&
    field.maxItems !== undefined &&
    (field.minItems as number) > (field.maxItems as number)
  ) {
    return false;
  }
  if (
    field.minimum !== undefined &&
    field.maximum !== undefined &&
    (field.minimum as number) > (field.maximum as number)
  ) {
    return false;
  }
  if (field.pattern !== undefined) {
    if (typeof field.pattern !== "string") return false;
    try {
      new RegExp(field.pattern);
    } catch {
      return false;
    }
  }
  if (field.enum !== undefined) {
    if (
      type === "array" ||
      !Array.isArray(field.enum) ||
      field.enum.length === 0 ||
      !field.enum.every((value) => isScalarForType(type, value))
    ) {
      return false;
    }
  }
  if (type === "array") {
    if (!isRecord(field.items) || !hasOnlyKeys(field.items, ["type"])) {
      return false;
    }
    return (
      typeof field.items.type === "string" &&
      scalarTypes.includes(field.items.type as never)
    );
  }
  return field.items === undefined;
}

export function isBusinessParameterSchema(
  value: unknown,
): value is BusinessParameterSchema {
  if (
    !isRecord(value) ||
    !hasOnlyKeys(value, [
      "type",
      "description",
      "properties",
      "required",
      "additionalProperties",
    ]) ||
    value.type !== "object" ||
    !isRecord(value.properties)
  ) {
    return false;
  }
  if (
    value.description !== undefined &&
    typeof value.description !== "string"
  ) {
    return false;
  }
  if (
    value.additionalProperties !== undefined &&
    value.additionalProperties !== false
  ) {
    return false;
  }
  if (
    value.required !== undefined &&
    (!Array.isArray(value.required) ||
      !value.required.every(
        (key) =>
          typeof key === "string" &&
          !forbiddenParameterKey(key) &&
          Object.hasOwn(value.properties as Record<string, unknown>, key),
      ) ||
      new Set(value.required).size !== value.required.length)
  ) {
    return false;
  }
  return Object.entries(value.properties).every(
    ([key, field]) => !forbiddenParameterKey(key) && validField(field),
  );
}

function fieldError(
  field: BusinessParameterField,
  value: unknown,
  path: string,
): string | null {
  if (field.type === "array") {
    if (!Array.isArray(value)) return `${path} doit être un tableau`;
    if (field.minItems !== undefined && value.length < field.minItems) {
      return `${path} contient trop peu d’éléments`;
    }
    if (field.maxItems !== undefined && value.length > field.maxItems) {
      return `${path} contient trop d’éléments`;
    }
    for (const [index, item] of value.entries()) {
      if (!isScalarForType(field.items!.type, item)) {
        return `${path}[${index}] a un type invalide`;
      }
    }
    return null;
  }
  if (!isScalarForType(field.type, value)) return `${path} a un type invalide`;
  if (field.enum && !field.enum.includes(value as string | number | boolean)) {
    return `${path} n’appartient pas à l’énumération`;
  }
  if (field.type === "string") {
    const text = value as string;
    if (field.minLength !== undefined && text.length < field.minLength) {
      return `${path} est trop court`;
    }
    if (field.maxLength !== undefined && text.length > field.maxLength) {
      return `${path} est trop long`;
    }
    if (field.pattern && !new RegExp(field.pattern).test(text)) {
      return `${path} ne respecte pas le format attendu`;
    }
  }
  if (field.type === "number" || field.type === "integer") {
    const number = value as number;
    if (field.minimum !== undefined && number < field.minimum) {
      return `${path} est sous le minimum`;
    }
    if (field.maximum !== undefined && number > field.maximum) {
      return `${path} dépasse le maximum`;
    }
    if (
      field.exclusiveMinimum !== undefined &&
      number <= field.exclusiveMinimum
    ) {
      return `${path} doit être strictement supérieur au minimum`;
    }
    if (
      field.exclusiveMaximum !== undefined &&
      number >= field.exclusiveMaximum
    ) {
      return `${path} doit être strictement inférieur au maximum`;
    }
  }
  return null;
}

export function businessParameterError(
  schema: BusinessParameterSchema,
  parameters: unknown,
): string | null {
  if (!isRecord(parameters)) return "Les paramètres doivent être un objet";
  for (const key of Object.keys(parameters)) {
    if (forbiddenParameterKey(key) || !Object.hasOwn(schema.properties, key)) {
      return `Paramètre inconnu ou interdit : ${key}`;
    }
  }
  for (const key of schema.required ?? []) {
    if (!Object.hasOwn(parameters, key))
      return `Paramètre requis absent : ${key}`;
  }
  for (const [key, value] of Object.entries(parameters)) {
    const error = fieldError(schema.properties[key]!, value, key);
    if (error) return error;
  }
  return null;
}

const parameterSchema = z
  .unknown()
  .refine(
    isBusinessParameterSchema,
    "Schéma de paramètres JSON Schema invalide",
  );
const executorKey = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/)
  .nullable()
  .default(null);

export const businessActionCreateSchema = z
  .object({
    key: actionKeySchema,
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().min(1).max(2000),
    target: z.enum(["property", "global"]),
    parameter_schema: parameterSchema,
    active: z.boolean().optional().default(true),
    executor_key: executorKey,
  })
  .strict();

export const businessActionUpdateSchema = businessActionCreateSchema.extend({
  version: z.number().int().positive(),
});

const definitionJustification = z.string().trim().min(1).max(2000);
const definitionIdempotencyKey = z.string().trim().min(8).max(200);
const definitionMetadata = {
  justification: definitionJustification,
  idempotency_key: definitionIdempotencyKey,
};

export const businessActionDefinitionCreateSchema = businessActionCreateSchema
  .omit({ executor_key: true })
  .extend({ active: z.boolean(), ...definitionMetadata })
  .strict();

export const businessActionDefinitionUpdateSchema = businessActionUpdateSchema
  .omit({ executor_key: true })
  .extend({ active: z.boolean(), ...definitionMetadata })
  .strict();

export const businessActionDefinitionActivationSchema = z
  .object({
    key: businessActionCreateSchema.shape.key,
    version: z.number().int().positive(),
    active: z.boolean(),
    ...definitionMetadata,
  })
  .strict();

export const businessActionDefinitionReviewSchema = z
  .object({
    version: z.number().int().positive(),
    action: z.enum(["accept", "reject"]),
    review_note: z.string().trim().max(1000).optional(),
  })
  .strict();

export const businessActionDefinitionFilterSchema = z
  .object({
    status: z.enum(["proposed", "applied", "rejected"]).optional(),
    action_key: businessActionCreateSchema.shape.key.optional(),
  })
  .strict();

export const businessActionProposalSchema = z
  .object({
    action_key: actionKeySchema,
    action_version: z.number().int().positive(),
    parameters: z.record(z.string(), z.unknown()),
    justification: z.string().trim().min(1).max(2000),
    evidence: z
      .array(
        z
          .object({
            type: z.enum(["listing", "photo", "note", "observation", "other"]),
            reference: z.string().trim().min(1).max(500),
            detail: z
              .string()
              .trim()
              .max(2000)
              .nullable()
              .optional()
              .default(null),
          })
          .strict(),
      )
      .max(20)
      .optional()
      .default([]),
    target_versions: z
      .array(
        z
          .object({
            target_type: z.literal("property"),
            target_id: z.string().uuid(),
            version: z.number().int().positive(),
          })
          .strict(),
      )
      .max(20)
      .optional()
      .default([]),
    idempotency_key: z.string().trim().min(8).max(200),
  })
  .strict();

export const businessActionProposalFilterSchema = z
  .object({
    status: z
      .enum([
        "proposed",
        "accepted",
        "rejected",
        "integration_required",
        "executed",
        "failed",
      ])
      .optional(),
    action_key: actionKeySchema.optional(),
  })
  .strict();

export const businessActionReviewSchema = z
  .object({
    version: z.number().int().positive(),
    action: z.enum(["accept", "modify", "reject"]),
    parameters: z.record(z.string(), z.unknown()).optional(),
    review_note: z.string().trim().max(1000).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.action === "modify" && value.parameters === undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Des paramètres modifiés sont requis",
        path: ["parameters"],
      });
    }
    if (value.action !== "modify" && value.parameters !== undefined) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Les paramètres ne sont modifiables qu’avec modify",
        path: ["parameters"],
      });
    }
  });

export const businessActionExecuteSchema = z
  .object({ version: z.number().int().positive() })
  .strict();

export type BusinessActionCreateInput = z.infer<
  typeof businessActionCreateSchema
>;
export type BusinessActionUpdateInput = z.infer<
  typeof businessActionUpdateSchema
>;
export type BusinessActionDefinitionCreateInput = z.infer<
  typeof businessActionDefinitionCreateSchema
>;
export type BusinessActionDefinitionUpdateInput = z.infer<
  typeof businessActionDefinitionUpdateSchema
>;
export type BusinessActionDefinitionActivationInput = z.infer<
  typeof businessActionDefinitionActivationSchema
>;
export type BusinessActionDefinitionReviewInput = z.infer<
  typeof businessActionDefinitionReviewSchema
>;
export type BusinessActionDefinitionFilter = z.infer<
  typeof businessActionDefinitionFilterSchema
>;
export type BusinessActionProposalInput = z.infer<
  typeof businessActionProposalSchema
>;
export type BusinessActionProposalFilter = z.infer<
  typeof businessActionProposalFilterSchema
>;
export type BusinessActionReviewInput = z.infer<
  typeof businessActionReviewSchema
>;
