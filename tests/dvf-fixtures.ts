import type { PropertyDetail, PropertyLocation } from "../src/shared/types";
import type { DvfRawRow, DvfSourceRows } from "../src/worker/dvf-scoring";
import { propertyFactory } from "./helpers";

export const DVF_TEST_RESOURCE_ID = "57ec266f-be5f-4daf-a9ce-b3af60391708";
export const DVF_TEST_DELIVERY = "2026-12-01T00:00:00.000Z:fixture-v1";

export function dvfLocation(): PropertyLocation {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    property_id: "99999999-9999-4999-8999-999999999999",
    normalized_address: "1 rue du Sujet, 75011 Paris",
    latitude: 48.85,
    longitude: 2.35,
    uncertainty_radius_m: 25,
    precision: "rooftop",
    source: "fixture",
    source_reference: null,
    reason: "Fixture DVF",
    status: "current",
    reported_confidence: 0.9,
    validated_confidence: 0.9,
    verified_by_user: true,
    author: "user",
    created_at: "2026-01-01T00:00:00.000Z",
    reviewed_at: null,
    review_note: null,
    evidence: [],
  };
}

export function dvfProperty(): PropertyDetail {
  const location = dvfLocation();
  return {
    ...propertyFactory({
      id: location.property_id,
      version: 2,
      address_label: location.normalized_address,
      price_eur: 700_000,
      surface_m2: 70,
      bedrooms: 2,
      bedrooms_status: "confirmed",
      location,
    }),
    locations: [location],
    photos: [],
    comments: [],
    listing_observations: [],
    merge_proposals: [],
  };
}

export function dvfRow(mutation: string, overrides: DvfRawRow = {}): DvfRawRow {
  return {
    __id: 1,
    id_mutation: mutation,
    date_mutation: "2026-06-01",
    numero_disposition: "000001",
    nature_mutation: "Vente",
    valeur_fonciere: 700_000,
    adresse_numero: 10,
    adresse_suffixe: null,
    adresse_nom_voie: "RUE DU COMPARABLE",
    code_postal: "75011",
    code_commune: "75011",
    nom_commune: "Paris",
    id_parcelle: `75011000AA${mutation.replace(/\D/g, "").padStart(4, "0").slice(-4)}`,
    ancien_id_parcelle: null,
    nombre_lots: 1,
    code_type_local: 2,
    type_local: "Appartement",
    surface_reelle_bati: 70,
    nombre_pieces_principales: 3,
    surface_terrain: null,
    longitude: 2.351,
    latitude: 48.851,
    ...overrides,
  };
}

export function dvfRows(): DvfRawRow[] {
  return [
    dvfRow("mutation-a", {
      __id: 1,
      surface_reelle_bati: 40,
      nombre_pieces_principales: 2,
      nombre_lots: 2,
    }),
    dvfRow("mutation-a", {
      __id: 2,
      surface_reelle_bati: 30,
      nombre_pieces_principales: 1,
      nombre_lots: 2,
    }),
    dvfRow("mutation-b", {
      __id: 3,
      date_mutation: "2026-05-01",
      valeur_fonciere: 900_000,
      adresse_numero: 20,
      surface_reelle_bati: 80,
      nombre_pieces_principales: 4,
      latitude: 48.852,
      longitude: 2.352,
    }),
    dvfRow("mutation-c", {
      __id: 4,
      date_mutation: "2026-04-01",
      valeur_fonciere: 600_000,
      adresse_numero: 30,
      surface_reelle_bati: 60,
      nombre_pieces_principales: 2,
      latitude: 48.853,
      longitude: 2.353,
    }),
    dvfRow("mutation-d", {
      __id: 5,
      date_mutation: "2026-03-01",
      valeur_fonciere: 750_000,
      adresse_numero: 40,
      surface_reelle_bati: 75,
      latitude: 48.854,
      longitude: 2.354,
    }),
    dvfRow("mutation-e", {
      __id: 6,
      date_mutation: "2026-02-01",
      valeur_fonciere: 650_000,
      adresse_numero: 50,
      surface_reelle_bati: 65,
      latitude: 48.855,
      longitude: 2.355,
    }),
    dvfRow("mutation-f", {
      __id: 7,
      date_mutation: "2026-01-01",
      valeur_fonciere: 550_000,
      adresse_numero: 60,
      surface_reelle_bati: 55,
      nombre_pieces_principales: 2,
      latitude: 48.856,
      longitude: 2.356,
    }),
  ];
}

const DVF_CSV_COLUMNS = [
  "id_mutation",
  "date_mutation",
  "numero_disposition",
  "nature_mutation",
  "valeur_fonciere",
  "adresse_numero",
  "adresse_suffixe",
  "adresse_nom_voie",
  "code_postal",
  "code_commune",
  "nom_commune",
  "id_parcelle",
  "ancien_id_parcelle",
  "nombre_lots",
  "code_type_local",
  "type_local",
  "surface_reelle_bati",
  "nombre_pieces_principales",
  "surface_terrain",
  "longitude",
  "latitude",
] as const;

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function dvfCsv(rows = dvfRows()): string {
  const header = DVF_CSV_COLUMNS.join(",");
  const lines = rows.map((row) =>
    DVF_CSV_COLUMNS.map((column) => csvCell(row[column])).join(","),
  );
  return `\uFEFF${[header, ...lines].join("\r\n")}\r\n`;
}

export function dvfSource(rows = dvfRows()): DvfSourceRows {
  return {
    resource_id: DVF_TEST_RESOURCE_ID,
    delivery: DVF_TEST_DELIVERY,
    title: "DVF fixture",
    source_url: `https://www.data.gouv.fr/datasets/demandes-de-valeurs-foncieres-geolocalisees/#/resources/${DVF_TEST_RESOURCE_ID}`,
    rows,
  };
}

export function dvfMetadata(
  resourceId = DVF_TEST_RESOURCE_ID,
  delivery = DVF_TEST_DELIVERY,
): Record<string, unknown> {
  const separator = delivery.lastIndexOf(":");
  const lastModified = delivery.slice(0, separator);
  const checksum = delivery.slice(separator + 1);
  return {
    id: resourceId,
    title: "DVF fixture",
    last_modified: lastModified,
    checksum: { value: checksum },
  };
}
