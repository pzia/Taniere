export type Author = "user" | "agent";
export type LocationStatus = "proposed" | "current" | "historical" | "rejected";
export type LocationPrecision =
  "approximate" | "interpolated" | "rooftop" | "manual";
export type TravelMode = "walk" | "transit";
export type TravelScheduleType = "base_schedule" | "theoretical";

export interface TravelEstimation {
  provider: "prim" | "ban" | "geoplateforme" | "motis";
  schedule_type: TravelScheduleType;
  requested_at: string;
  time_zone?: string | null;
  calendar_version?: string | null;
  rule_version?: string | null;
  engine_version: string | null;
  gtfs_version: string | null;
  osm_version: string | null;
  data_valid_from: string | null;
  data_valid_until: string | null;
}

export type MetadataType = "text" | "number" | "boolean" | "date" | "enum";
export type MetadataValue = string | number | boolean;
export type BedroomStatus =
  "confirmed" | "approximate" | "disputed" | "unknown";
export type LinkStatus =
  "unknown" | "active" | "broken" | "expired" | "redirected";
export type AvailabilityStatus =
  "unknown" | "available" | "unavailable" | "archived";
export type MergeProposalStatus = "proposed" | "accepted" | "rejected";

export interface Status {
  code: string;
  label: string;
  color: string;
  sort_order: number;
  is_candidate: boolean;
  active: boolean;
}

export type LocationEvidenceType = "listing" | "observation" | "photo";

export interface LocationEvidenceInput {
  type: LocationEvidenceType;
  reference: string;
  detail: string | null;
}

export interface LocationEvidence extends LocationEvidenceInput {
  location_id: string;
  created_at: string;
}

export interface PropertyPhoto {
  id: string;
  property_id: string;
  author: Author;
  url_id: string | null;
  url: string;
  position: number;
  caption: string | null;
  is_significant: boolean;
  created_at: string;
  detection_id?: string | null;
}

export interface ListingPhotoCandidate {
  url: string;
  page_url: string;
  alt: string | null;
  position: number;
  width: number | null;
  height: number | null;
}

export interface ListingPhotoDetectionResult {
  detection_id: string;
  property_id: string;
  url_id: string | null;
  source_url: string;
  final_url: string;
  http_status: number;
  detected_at: string;
  author: Author;
  warnings: string[];
  candidates: ListingPhotoCandidate[];
  replayed: boolean;
}

export interface PropertyLocation {
  id: string;
  property_id: string;
  normalized_address: string;
  latitude: number;
  longitude: number;
  uncertainty_radius_m: number | null;
  precision: LocationPrecision;
  source: string;
  source_reference: string | null;
  reason: string;
  status: LocationStatus;
  reported_confidence: number | null;
  validated_confidence: number | null;
  verified_by_user: boolean;
  author: Author;
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
  evidence: LocationEvidence[];
}

export interface MetadataDefinition {
  key: string;
  value_type: MetadataType;
  unit: string | null;
  filterable: boolean;
  state: "proposed" | "active" | "rejected";
  enum_values: string[] | null;
  author: Author;
  created_at: string;
  updated_at: string;
}

export interface PropertyMetadata {
  definition_key: string;
  value: MetadataValue;
  source: string;
  confidence: number | null;
  value_type: MetadataType;
  unit: string | null;
  updated_at: string;
}

export interface PropertyComment {
  id: string;
  property_id: string;
  body: string;
  origin: Author;
  created_at: string;
  updated_at: string;
}

export interface PropertyUrl {
  id: string;
  property_id: string;
  url: string;
  position: number;
  created_at: string;
  last_verified_at: string | null;
  link_status: LinkStatus;
  availability: AvailabilityStatus;
}

export interface ListingObservation {
  id: string;
  property_id: string;
  url_id: string;
  url: string;
  observed_at: string;
  price_eur: number | null;
  surface_m2: number | null;
  bedrooms: number | null;
  bedrooms_status: BedroomStatus;
  service_rooms: number | null;
  convertible_rooms: number | null;
  living_room_m2: number | null;
  source: string;
  source_reference: string | null;
  confidence: number | null;
  author: Author;
  created_at: string;
}

export interface MergeProposal {
  id: string;
  source_property_id: string;
  target_property_id: string;
  reason: string;
  status: MergeProposalStatus;
  proposed_by: Author;
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
}

export interface TravelDestination {
  context_key: string;
  destination_id: string;
  name: string;
  destination_version: number;
  active: boolean;
  included: boolean;
  filtered: boolean;
  max_seconds: number | null;
  duration_seconds: number | null;
  best_mode: TravelMode | null;
  distance_m: number | null;
  partial: boolean;
  approximate: boolean;
  uncertainty_radius_m: number | null;
  threshold_passed: boolean | null;
  error: string | null;
  error_code?: string;
  estimation?: TravelEstimation;
}

export interface Property {
  id: string;
  numeric_id: number;
  version: number;
  status_code: string;
  status_label: string;
  status_color: string;
  is_candidate: boolean;
  address_label: string;
  price_eur: number;
  surface_m2: number;
  bedrooms: number | null;
  bedrooms_status: BedroomStatus;
  service_rooms: number | null;
  convertible_rooms: number | null;
  living_room_m2: number | null;
  ceiling_height_m: number | null;
  building_year: number | null;
  description: string | null;
  user_notes: string;
  agent_notes: string;
  agent_notes_last_writer: Author;
  merged_into_property_id: string | null;
  created_at: string;
  updated_at: string;
  location: PropertyLocation | null;
  cover_photo: PropertyPhoto | null;
  metadata: PropertyMetadata[];
  urls: PropertyUrl[];
  travel: TravelDestination[];
}

export interface PropertyDetail extends Property {
  locations: PropertyLocation[];
  photos: PropertyPhoto[];
  comments: PropertyComment[];
  listing_observations: ListingObservation[];
  merge_proposals: MergeProposal[];
}

export interface AddressEnrichmentResult {
  property: PropertyDetail;
  location_id: string;
  replayed: boolean;
}

export interface Destination {
  id: string;
  name: string;
  name_key: string;
  address_label: string;
  latitude: number | null;
  longitude: number | null;
  active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface DestinationLimit {
  destination_id: string;
  max_seconds: number;
}

export interface PropertyFilters {
  candidates_only: boolean;
  status_code?: string;
  min_price_eur?: number;
  max_price_eur?: number;
  min_surface_m2?: number;
  max_surface_m2?: number;
  min_bedrooms?: number;
  max_bedrooms?: number;
  bedrooms_status?: BedroomStatus;
  min_service_rooms?: number;
  max_service_rooms?: number;
  min_convertible_rooms?: number;
  max_convertible_rooms?: number;
  min_living_room_m2?: number;
  max_living_room_m2?: number;
  min_ceiling_height_m?: number;
  max_ceiling_height_m?: number;
  building_year_min?: number;
  building_year_max?: number;
  building_age_min?: number;
  building_age_max?: number;
  metadata?: Record<string, MetadataValue>;
  destination_limits: DestinationLimit[];
  travel_context?: string;
  sort?:
    | "updated_desc"
    | "price_asc"
    | "price_desc"
    | "surface_desc"
    | "numeric_id_asc";
}

export interface SavedFilter {
  id: string;
  name: string;
  criteria: Omit<PropertyFilters, "destination_limits" | "candidates_only">;
  candidates_only: boolean;
  destination_limits: DestinationLimit[];
  created_at: string;
  updated_at: string;
}

export interface TravelJob {
  id: string;
  location_id: string;
  destination_id: string;
  destination_version: number;
  context_key: string;
  provider_key: string;
  status: "pending" | "sent" | "running" | "done" | "failed";
  attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  sent_at: string | null;
  requested_at?: string | null;
}

export interface GeocodeResult {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  precision: LocationPrecision;
  confidence: number | null;
  source_reference: string | null;
  result_type?: string | null;
}

export type BusinessActionTarget = "property" | "global";
export type BusinessActionExecutorKey = string;
export type BusinessActionStatus =
  | "proposed"
  | "accepted"
  | "rejected"
  | "integration_required"
  | "executed"
  | "failed";

export interface BusinessParameterField {
  type: "string" | "number" | "integer" | "boolean" | "array";
  description?: string;
  enum?: Array<string | number | boolean>;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  minItems?: number;
  maxItems?: number;
  items?: {
    type: "string" | "number" | "integer" | "boolean";
  };
}

export interface BusinessParameterSchema {
  type: "object";
  description?: string;
  properties: Record<string, BusinessParameterField>;
  required?: string[];
  additionalProperties?: false;
}

export interface BusinessAction {
  key: string;
  name: string;
  description: string;
  target: BusinessActionTarget;
  parameter_schema: BusinessParameterSchema;
  version: number;
  active: boolean;
  executor_key: BusinessActionExecutorKey | null;
  executor_status: "available" | "integration_required";
  author: Author;
  created_at: string;
  updated_at: string;
}

export interface BusinessActionEvidence {
  type: "listing" | "photo" | "note" | "observation" | "other";
  reference: string;
  detail: string | null;
}

export interface BusinessActionTargetVersion {
  target_type: "property";
  target_id: string;
  version: number;
}

export interface BusinessActionProposal {
  id: string;
  action_key: string;
  action_version: number;
  parameters: Record<string, unknown>;
  justification: string;
  evidence: BusinessActionEvidence[];
  target_versions: BusinessActionTargetVersion[];
  status: BusinessActionStatus;
  version: number;
  proposed_by: Author;
  created_at: string;
  updated_at: string;
  reviewed_by: Author | null;
  reviewed_at: string | null;
  review_note: string | null;
  idempotency_key: string;
  execution_result: Record<string, unknown> | null;
  error_message: string | null;
}

export type BusinessActionDefinitionOperation =
  "create" | "update" | "set_active";
export type BusinessActionDefinitionStatus =
  "proposed" | "applied" | "rejected";

export interface BusinessActionDefinitionProposal {
  id: string;
  operation: BusinessActionDefinitionOperation;
  action_key: string;
  action_version: number | null;
  definition: Record<string, unknown>;
  justification: string;
  status: BusinessActionDefinitionStatus;
  version: number;
  proposed_by: Author;
  created_at: string;
  updated_at: string;
  reviewed_by: Author | null;
  reviewed_at: string | null;
  review_note: string | null;
  idempotency_key: string;
}

export interface BusinessActionAudit {
  id: string;
  proposal_id: string | null;
  definition_proposal_id: string | null;
  action_key: string;
  action_version: number;
  status: string;
  author: Author;
  details: Record<string, unknown>;
  created_at: string;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}
