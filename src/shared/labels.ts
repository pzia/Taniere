import type {
  Author,
  AvailabilityStatus,
  BedroomStatus,
  BusinessActionStatus,
  BusinessActionTarget,
  LinkStatus,
  LocationEvidenceType,
  LocationPrecision,
  LocationStatus,
  MergeProposalStatus,
  MetadataDefinition,
  MetadataType,
  TravelJob,
} from "./types";

export const locationStatusLabels: Record<LocationStatus, string> = {
  proposed: "Proposée",
  current: "Actuelle",
  historical: "Historique",
  rejected: "Refusée",
};

export const locationPrecisionLabels: Record<LocationPrecision, string> = {
  approximate: "Approximative",
  interpolated: "Interpolée",
  rooftop: "Toit",
  manual: "Manuelle",
};

export const bedroomStatusLabels: Record<BedroomStatus, string> = {
  confirmed: "Confirmé",
  approximate: "Approximatif",
  disputed: "Contesté",
  unknown: "Inconnu",
};

export const locationEvidenceLabels: Record<LocationEvidenceType, string> = {
  listing: "Annonce",
  observation: "Observation",
  photo: "Photo",
};

export const authorLabels: Record<Author, string> = {
  user: "Utilisateur",
  agent: "Agent",
};

export const linkStatusLabels: Record<LinkStatus, string> = {
  unknown: "Non vérifié",
  active: "Actif",
  broken: "Cassé",
  expired: "Expiré",
  redirected: "Redirigé",
};

export const availabilityStatusLabels: Record<AvailabilityStatus, string> = {
  unknown: "Disponibilité inconnue",
  available: "Disponible",
  unavailable: "Indisponible",
  archived: "Archivée",
};

export const mergeProposalStatusLabels: Record<MergeProposalStatus, string> = {
  proposed: "Proposée",
  accepted: "Acceptée",
  rejected: "Refusée",
};

export const businessActionTargetLabels: Record<BusinessActionTarget, string> =
  {
    property: "Bien immobilier",
    global: "Globale",
  };

export const businessActionStatusLabels: Record<BusinessActionStatus, string> =
  {
    proposed: "Proposée",
    accepted: "Acceptée",
    rejected: "Refusée",
    integration_required: "Intégration requise",
    executed: "Exécutée",
    failed: "Échec",
  };

const businessActionAuditLabels: Record<string, string> = {
  catalog_created: "Action créée",
  catalog_updated: "Action modifiée",
};

export function businessActionStatusLabel(status: string): string {
  return (
    businessActionStatusLabels[status as BusinessActionStatus] ??
    businessActionAuditLabels[status] ??
    status
  );
}

export const travelJobStatusLabels: Record<TravelJob["status"], string> = {
  pending: "En attente",
  sent: "Envoyé",
  running: "En cours",
  done: "Terminé",
  failed: "Échec",
};

export const metadataStateLabels: Record<MetadataDefinition["state"], string> =
  {
    proposed: "Proposée",
    active: "Active",
    rejected: "Rejetée",
  };

export const metadataTypeLabels: Record<MetadataType, string> = {
  text: "Texte",
  number: "Nombre",
  boolean: "Booléen",
  date: "Date",
  enum: "Liste de valeurs",
};

const metadataLabels: Record<string, string> = {
  "storage.cellar": "Cave",
  "bathroom.type": "Type de salle de bains",
};

export function metadataLabel(key: string): string {
  return metadataLabels[key] ?? key.replaceAll(".", " · ");
}
