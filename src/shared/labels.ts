import type {
  Author,
  LocationEvidenceType,
  LocationPrecision,
  LocationStatus,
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

export const locationEvidenceLabels: Record<LocationEvidenceType, string> = {
  listing: "Annonce",
  observation: "Observation",
  photo: "Photo",
};

export const authorLabels: Record<Author, string> = {
  user: "Utilisateur",
  agent: "Agent",
};
