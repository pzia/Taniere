import {
  DVF_SCORE_LABELS,
  type DvfComparable,
  type DvfConfidence,
  type DvfScoringProfile,
  type DvfSubscore,
  type DvfWarning,
} from "../shared/dvf-comparables";
import type { PropertyDetail, PropertyLocation } from "../shared/types";
import { DomainError } from "./errors";

export type DvfRawRow = Record<string, unknown>;

export interface DvfSourceRows {
  resource_id: string;
  delivery: string;
  title: string;
  source_url: string;
  rows: DvfRawRow[];
}

export interface DvfSubject {
  property: PropertyDetail;
  location: PropertyLocation;
  localType: 1 | 2;
  rooms: number | null;
  normalizedAddress: string;
  addressNumber: number | null;
  parcelId: string | null;
  terrainM2: number | null;
}

export interface DvfScoringResult {
  comparables: DvfComparable[];
  warnings: DvfWarning[];
  confidence: DvfConfidence;
}

interface ScoreStats {
  missingCoordinates: number;
  invalidPrice: number;
  invalidSurface: number;
  invalidRooms: number;
  invalidDate: number;
  outsideDistance: number;
  excludedSubject: number;
  incompatibleType: number;
  incompatibleNature: number;
  multiLotGroups: number;
  missingSurface: number;
  contradictoryPrices: number;
}

const scoreKeys = Object.keys(DVF_SCORE_LABELS) as Array<
  keyof typeof DVF_SCORE_LABELS
>;

function numberValue(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function stringValue(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text || null;
}

export function normalizeAddressPart(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function metadataNumber(
  property: PropertyDetail,
  keys: string[],
): number | null {
  for (const key of keys) {
    const value = property.metadata.find(
      (item) => item.definition_key === key,
    )?.value;
    const parsed = numberValue(value);
    if (parsed !== null) return parsed;
  }
  return null;
}

function metadataText(property: PropertyDetail, keys: string[]): string | null {
  for (const key of keys) {
    const value = property.metadata.find(
      (item) => item.definition_key === key,
    )?.value;
    const text = stringValue(value);
    if (text) return text;
  }
  return null;
}

function inferredLocalType(property: PropertyDetail): 1 | 2 | null {
  const value = metadataText(property, [
    "dvf.code_type_local",
    "property_type",
    "type_local",
  ]);
  if (!value) return null;
  const normalized = normalizeAddressPart(value);
  if (value === "1" || normalized.includes("maison")) return 1;
  if (value === "2" || normalized.includes("appartement")) return 2;
  return null;
}

export function resolveDvfSubject(
  property: PropertyDetail,
  profile: DvfScoringProfile,
): { subject: DvfSubject; warnings: DvfWarning[] } {
  const location = property.location;
  if (!location) {
    throw new DomainError(
      422,
      "dvf_location_required",
      "Une localisation courante est requise pour rechercher des comparables DVF",
      { property_id: property.id },
    );
  }
  const warnings: DvfWarning[] = [];
  const metadataType = inferredLocalType(property);
  if (metadataType && metadataType !== profile.local_type) {
    warnings.push({
      code: "local_type_from_metadata",
      message: `Le type de local est lu dans les métadonnées du bien (${metadataType === 1 ? "maison" : "appartement"}) plutôt que dans le profil.`,
    });
  }
  const metadataRooms = metadataNumber(property, [
    "dvf.nombre_pieces_principales",
    "nombre_pieces_principales",
    "property.rooms",
    "rooms",
  ]);
  let rooms = metadataRooms;
  if (rooms !== null && (rooms <= 0 || rooms > 50)) rooms = null;
  if (
    rooms === null &&
    property.bedrooms !== null &&
    ["confirmed", "approximate"].includes(property.bedrooms_status)
  ) {
    rooms = property.bedrooms + 1;
    warnings.push({
      code: "rooms_derived",
      message:
        "Le nombre de pièces DVF est approximé par chambres + 1 ; renseigner le nombre de pièces principales améliore le score.",
    });
  }
  const addressNumber = /^\s*(\d{1,5})(?:\s|$)/.exec(
    location.normalized_address || property.address_label,
  );
  return {
    subject: {
      property,
      location,
      localType: metadataType ?? profile.local_type,
      rooms,
      normalizedAddress: normalizeAddressPart(
        `${location.normalized_address} ${property.address_label}`,
      ),
      addressNumber: addressNumber ? Number(addressNumber[1]) : null,
      parcelId: metadataText(property, [
        "dvf.id_parcelle",
        "id_parcelle",
        "property.id_parcelle",
      ]),
      terrainM2: metadataNumber(property, [
        "dvf.surface_terrain",
        "surface_terrain",
        "terrain_m2",
      ]),
    },
    warnings,
  };
}

export function haversineDistanceM(
  leftLatitude: number,
  leftLongitude: number,
  rightLatitude: number,
  rightLongitude: number,
): number {
  const radius = 6_371_008.8;
  const radians = (value: number) => (value * Math.PI) / 180;
  const deltaLatitude = radians(rightLatitude - leftLatitude);
  const deltaLongitude = radians(rightLongitude - leftLongitude);
  const left = radians(leftLatitude);
  const right = radians(rightLatitude);
  const haversine =
    Math.sin(deltaLatitude / 2) ** 2 +
    Math.cos(left) * Math.cos(right) * Math.sin(deltaLongitude / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

function clamp(value: number, minimum = 0, maximum = 1): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function logarithmicSimilarity(
  value: number | null,
  reference: number | null,
): number {
  if (value === null || reference === null || value <= 0 || reference <= 0) {
    return 0;
  }
  return clamp(1 - Math.abs(Math.log(value / reference)) / Math.log(10));
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function addWarning(
  warnings: Map<string, DvfWarning>,
  code: string,
  message: string,
  count = 1,
): void {
  const existing = warnings.get(code);
  if (existing) {
    existing.count = (existing.count ?? 1) + count;
    return;
  }
  warnings.set(code, { code, message, ...(count > 1 ? { count } : {}) });
}

function rawAddress(row: DvfRawRow): string {
  const number = numberValue(row.adresse_numero);
  const suffix = stringValue(row.adresse_suffixe) ?? "";
  const street = stringValue(row.adresse_nom_voie);
  const postal = stringValue(row.code_postal);
  const commune = stringValue(row.nom_commune);
  const firstLine = [number === null ? null : String(number), suffix, street]
    .filter(Boolean)
    .join(" ");
  return (
    [firstLine, [postal, commune].filter(Boolean).join(" ")]
      .filter(Boolean)
      .join(", ") || "Adresse DVF non renseignée"
  );
}

function validDate(value: string | null, today: string): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return (
    Number.isFinite(timestamp) &&
    new Date(timestamp).toISOString().slice(0, 10) === value &&
    value <= today
  );
}

function createStats(): ScoreStats {
  return {
    missingCoordinates: 0,
    invalidPrice: 0,
    invalidSurface: 0,
    invalidRooms: 0,
    invalidDate: 0,
    outsideDistance: 0,
    excludedSubject: 0,
    incompatibleType: 0,
    incompatibleNature: 0,
    multiLotGroups: 0,
    missingSurface: 0,
    contradictoryPrices: 0,
  };
}

interface Group {
  key: string;
  source: DvfSourceRows;
  rows: DvfRawRow[];
}

interface ScoredGroup {
  comparable: Omit<DvfComparable, "rank" | "score" | "subscores">;
  rawScore: number;
  subscores: DvfSubscore[];
  distance: number;
  date: string;
  key: string;
  hasSurface: boolean;
}

function scoreGroup(
  group: Group,
  subject: DvfSubject,
  profile: DvfScoringProfile,
  today: string,
  stats: ScoreStats,
): ScoredGroup | null {
  const rows = group.rows;
  const first = rows[0]!;
  const latitude = numberValue(first.latitude);
  const longitude = numberValue(first.longitude);
  if (latitude === null || longitude === null) return null;
  const distance = haversineDistanceM(
    subject.location.latitude,
    subject.location.longitude,
    latitude,
    longitude,
  );
  if (distance > profile.max_distance_m) {
    stats.outsideDistance += rows.length;
    return null;
  }

  const parcelIds = new Set(
    rows
      .flatMap((row) => [
        stringValue(row.id_parcelle),
        stringValue(row.ancien_id_parcelle),
      ])
      .filter((value): value is string => Boolean(value)),
  );
  const street = normalizeAddressPart(
    stringValue(first.adresse_nom_voie) ?? "",
  );
  const sameStreet = Boolean(
    street && subject.normalizedAddress.includes(street),
  );
  const rowNumber = numberValue(first.adresse_numero);
  const sameNumber =
    sameStreet &&
    subject.addressNumber !== null &&
    rowNumber === subject.addressNumber;
  const sameParcel = Boolean(
    subject.parcelId && parcelIds.has(subject.parcelId),
  );
  const uncertainty = subject.location.uncertainty_radius_m ?? 0;
  if (sameParcel || (sameNumber && distance <= Math.max(25, uncertainty))) {
    stats.excludedSubject += rows.length;
    return null;
  }

  const priceValues = Array.from(
    new Set(
      rows
        .map((row) => numberValue(row.valeur_fonciere))
        .filter((value): value is number => value !== null && value > 0),
    ),
  ).sort((left, right) => left - right);
  const price = priceValues[0];
  if (price === undefined) return null;
  const groupWarnings: DvfWarning[] = [];
  if (priceValues.length > 1) {
    stats.contradictoryPrices += 1;
    groupWarnings.push({
      code: "contradictory_prices",
      message: `Valeurs foncières contradictoires dans le groupe (${priceValues.join(", ")} €) ; la plus basse est affichée et toutes les observations sont conservées.`,
    });
  }

  const surfaceValues = rows.map((row) => numberValue(row.surface_reelle_bati));
  const hasInvalidSurface = surfaceValues.some(
    (value) => value !== null && (value <= 0 || value > 10_000),
  );
  if (hasInvalidSurface) {
    stats.invalidSurface += rows.length;
    return null;
  }
  const hasMissingSurface = surfaceValues.some((value) => value === null);
  const surface = hasMissingSurface
    ? null
    : surfaceValues.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  if (surface === null) {
    stats.missingSurface += 1;
    groupWarnings.push({
      code: "surface_unavailable",
      message:
        "Surface réelle bâtie manquante ou incomplète ; aucune surface Carrez n’est substituée et le sous-score de surface est nul.",
    });
  }

  const roomValues = rows.map((row) =>
    numberValue(row.nombre_pieces_principales),
  );
  const hasInvalidRooms = roomValues.some(
    (value) => value !== null && (value < 0 || value > 50),
  );
  if (hasInvalidRooms) {
    stats.invalidRooms += rows.length;
    return null;
  }
  const rooms = roomValues.some((value) => value === null)
    ? null
    : roomValues.reduce<number>((sum, value) => sum + (value ?? 0), 0);

  const dates = Array.from(
    new Set(rows.map((row) => stringValue(row.date_mutation)).filter(Boolean)),
  ).sort();
  const date = dates.at(-1) ?? null;
  if (!validDate(date, today)) {
    stats.invalidDate += rows.length;
    return null;
  }
  const addresses = Array.from(new Set(rows.map(rawAddress)));
  const coordinateVariants = new Set(
    rows.map((row) => `${String(row.latitude)}:${String(row.longitude)}`),
  );
  if (rows.length > 1) stats.multiLotGroups += 1;
  if (coordinateVariants.size > 1) {
    groupWarnings.push({
      code: "multiple_coordinates",
      message:
        "Les lignes du groupe ont plusieurs centres de parcelle ; la première coordonnée est utilisée et la distance reste approximative.",
    });
  }
  if (addresses.length > 1) {
    groupWarnings.push({
      code: "multiple_addresses",
      message:
        "Le groupe multi-lots contient plusieurs adresses ; toutes sont conservées.",
    });
  }

  const periodDays = profile.period_months * 30.4375;
  const ageDays = Math.max(
    0,
    (Date.parse(`${today}T00:00:00.000Z`) -
      Date.parse(`${date}T00:00:00.000Z`)) /
      86_400_000,
  );
  const distanceScore = clamp(
    1 - Math.log1p(distance) / Math.log1p(profile.max_distance_m),
  );
  const commune = normalizeAddressPart(stringValue(first.nom_commune) ?? "");
  const sameCommune = Boolean(
    commune && subject.normalizedAddress.includes(commune),
  );
  const addressScore = sameParcel
    ? 1
    : sameNumber
      ? 0.95
      : sameStreet
        ? 0.8
        : sameCommune
          ? 0.45
          : 0.1;
  const surfaceScore = logarithmicSimilarity(
    surface,
    subject.property.surface_m2,
  );
  const roomsScore =
    rooms === null || subject.rooms === null
      ? 0
      : clamp(1 - Math.abs(rooms - subject.rooms) / Math.max(3, subject.rooms));
  const recencyScore = clamp(1 - ageDays / periodDays);
  const priceScore = profile.include_price
    ? logarithmicSimilarity(price, subject.property.price_eur)
    : 0;
  const terrainScore =
    subject.terrainM2 !== null
      ? logarithmicSimilarity(
          numberValue(first.surface_terrain),
          subject.terrainM2,
        )
      : 0.2;
  const characteristicsScore = 0.6 + 0.4 * terrainScore;
  const rawScores = {
    distance: 0.75 * distanceScore + 0.25 * addressScore,
    surface: surfaceScore,
    rooms: roomsScore,
    recency: recencyScore,
    price: priceScore,
    characteristics: characteristicsScore,
  };
  const details = {
    distance: `${Math.round(distance)} m approximatifs ; ${sameParcel ? "même parcelle" : sameNumber ? "même voie et numéro" : sameStreet ? "même voie" : sameCommune ? "même commune" : "adresse différente"} ; centre de parcelle DVF.`,
    surface:
      surface === null
        ? "Surface réelle bâtie indisponible ; Carrez non substitué."
        : `${round(surface, 1)} m² DVF contre ${round(subject.property.surface_m2, 1)} m² pour le bien, similarité logarithmique.`,
    rooms:
      rooms === null || subject.rooms === null
        ? "Nombre de pièces incomplet d’un côté ou de l’autre."
        : `${rooms} pièce(s) DVF contre ${subject.rooms} pour le bien.`,
    recency: `Mutation du ${date}, à ${Math.round(ageDays)} jour(s) du calcul.`,
    price: profile.include_price
      ? `${price} € DVF contre ${subject.property.price_eur} € pour le bien.`
      : "Critère désactivé pour éviter un biais circulaire.",
    characteristics: `Type de local compatible ; ${subject.terrainM2 === null ? "terrain du bien non renseigné, part neutre" : "similarité du terrain incluse"}.`,
  };
  const activeTotal = scoreKeys.reduce(
    (sum, key) =>
      sum +
      (key === "price" && !profile.include_price ? 0 : profile.weights[key]),
    0,
  );
  const subscores = scoreKeys.map((key): DvfSubscore => {
    const weight =
      key === "price" && !profile.include_price ? 0 : profile.weights[key];
    const normalizedWeight = activeTotal > 0 ? (weight / activeTotal) * 100 : 0;
    return {
      key,
      label: DVF_SCORE_LABELS[key],
      score: round(rawScores[key], 4),
      weight,
      normalized_weight: round(normalizedWeight),
      points: round(rawScores[key] * normalizedWeight),
      detail: details[key],
    };
  });
  const rawScore = scoreKeys.reduce((sum, key) => {
    const weight =
      key === "price" && !profile.include_price ? 0 : profile.weights[key];
    const normalizedWeight = activeTotal > 0 ? (weight / activeTotal) * 100 : 0;
    return sum + rawScores[key] * normalizedWeight;
  }, 0);
  const address = rawAddress(first);
  return {
    comparable: {
      id_mutation: stringValue(first.id_mutation) ?? "",
      numero_disposition: stringValue(first.numero_disposition) ?? "",
      date_mutation: date,
      price_eur: price,
      price_observations_eur: priceValues,
      surface_m2: surface === null ? null : round(surface, 2),
      surface_origin: surface === null ? "unavailable" : "surface_reelle_bati",
      price_per_m2: surface ? Math.round(price / surface) : null,
      price_per_m2_rule: surface
        ? "Valeur foncière du groupe comptée une fois divisée par la somme des surfaces réelles bâties ; aucune surface Carrez ajoutée."
        : "Indisponible sans surface réelle bâtie complète.",
      address,
      address_variants: addresses,
      distance_m: round(distance, 1),
      approximate_distance: true,
      latitude,
      longitude,
      room_count: rooms,
      lot_count: Math.max(
        rows.length,
        ...rows.map((row) => numberValue(row.nombre_lots) ?? 0),
      ),
      resource_id: group.source.resource_id,
      delivery: group.source.delivery,
      delivery_title: group.source.title,
      source_url: group.source.source_url,
      warnings: groupWarnings,
    },
    rawScore,
    subscores,
    distance,
    date,
    key: group.key,
    hasSurface: surface !== null,
  };
}

function confidenceFor(
  scored: ScoredGroup[],
  subject: DvfSubject,
  warnings: Map<string, DvfWarning>,
  today: string,
  profile: DvfScoringProfile,
): DvfConfidence {
  const factors: string[] = [];
  const countScore = clamp(scored.length / 5) * 0.25;
  factors.push(`${scored.length} candidat(s) retenu(s), objectif 5.`);
  const latest = scored.length
    ? scored
        .map((item) => item.date)
        .sort()
        .at(-1)!
    : today;
  const latestAge = Math.max(
    0,
    (Date.parse(`${today}T00:00:00.000Z`) -
      Date.parse(`${latest}T00:00:00.000Z`)) /
      86_400_000,
  );
  const freshnessScore =
    clamp(1 - latestAge / (profile.period_months * 30.4375)) * 0.15;
  factors.push(`Mutation la plus récente : ${latest}.`);
  const precisionScore =
    subject.location.precision === "rooftop" ||
    subject.location.precision === "manual"
      ? 0.1
      : subject.location.precision === "interpolated"
        ? 0.07
        : 0.03;
  factors.push(
    `Localisation sujet ${subject.location.precision}, distances DVF calculées depuis des centres de parcelle.`,
  );
  const surfaceScore = scored.length
    ? (scored.filter((item) => item.hasSurface).length / scored.length) * 0.1
    : 0;
  factors.push(
    `${scored.filter((item) => item.hasSurface).length}/${scored.length} candidat(s) avec surface réelle bâtie complète.`,
  );
  const uncertaintyPenalty =
    (subject.location.uncertainty_radius_m ?? 0) > 100 ? 0.05 : 0;
  const warningPenalty = Math.min(0.15, warnings.size * 0.015);
  const score = clamp(
    0.35 +
      countScore +
      freshnessScore +
      precisionScore +
      surfaceScore -
      uncertaintyPenalty -
      warningPenalty,
    0,
    0.9,
  );
  return {
    score: round(score, 3),
    level: score < 0.45 ? "low" : score < 0.7 ? "medium" : "high",
    factors,
  };
}

export function scoreDvfComparables(
  subject: DvfSubject,
  profile: DvfScoringProfile,
  sources: DvfSourceRows[],
  limit: number,
  now: Date,
): DvfScoringResult {
  const today = now.toISOString().slice(0, 10);
  const periodStart = new Date(now);
  periodStart.setUTCMonth(periodStart.getUTCMonth() - profile.period_months);
  const periodStartDate = periodStart.toISOString().slice(0, 10);
  const stats = createStats();
  const warnings = new Map<string, DvfWarning>();
  const groups = new Map<string, Group>();

  for (const source of sources) {
    for (const row of source.rows) {
      if (numberValue(row.code_type_local) !== subject.localType) {
        stats.incompatibleType += 1;
        continue;
      }
      if (stringValue(row.nature_mutation) !== "Vente") {
        stats.incompatibleNature += 1;
        continue;
      }
      const date = stringValue(row.date_mutation);
      if (!validDate(date, today) || date < periodStartDate) {
        stats.invalidDate += 1;
        continue;
      }
      const latitude = numberValue(row.latitude);
      const longitude = numberValue(row.longitude);
      if (
        latitude === null ||
        longitude === null ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
      ) {
        stats.missingCoordinates += 1;
        continue;
      }
      const price = numberValue(row.valeur_fonciere);
      if (price === null || price <= 0 || price > 100_000_000) {
        stats.invalidPrice += 1;
        continue;
      }
      const mutation = stringValue(row.id_mutation);
      const disposition = stringValue(row.numero_disposition);
      if (!mutation || !disposition) continue;
      const key = `${source.resource_id}:${mutation}:${disposition}`;
      const existing = groups.get(key);
      if (existing) existing.rows.push(row);
      else groups.set(key, { key, source, rows: [row] });
    }
  }

  const scored: ScoredGroup[] = [];
  for (const group of groups.values()) {
    group.rows.sort(
      (left, right) =>
        (numberValue(left.__id) ?? 0) - (numberValue(right.__id) ?? 0),
    );
    const result = scoreGroup(group, subject, profile, today, stats);
    if (result) scored.push(result);
  }
  scored.sort(
    (left, right) =>
      right.rawScore - left.rawScore ||
      left.distance - right.distance ||
      right.date.localeCompare(left.date) ||
      left.key.localeCompare(right.key),
  );
  const selected = scored.slice(0, limit);
  const comparables = selected.map((item, index) => ({
    ...item.comparable,
    rank: index + 1,
    score: round(clamp(item.rawScore, 0, 100)),
    subscores: item.subscores,
  }));

  const warningMessages: Array<[keyof ScoreStats, string, string]> = [
    [
      "missingCoordinates",
      "missing_coordinates",
      "Lignes sans coordonnées exploitables exclues ; aucune distance inventée.",
    ],
    [
      "invalidPrice",
      "invalid_price",
      "Prix absents ou aberrants exclus (borne documentée : 100 M€).",
    ],
    [
      "invalidSurface",
      "invalid_surface",
      "Surfaces aberrantes exclues (borne documentée : 10 000 m²).",
    ],
    [
      "invalidRooms",
      "invalid_rooms",
      "Nombres de pièces aberrants exclus (borne documentée : 50).",
    ],
    [
      "invalidDate",
      "invalid_date",
      "Dates invalides, futures ou hors période exclues.",
    ],
    [
      "outsideDistance",
      "outside_distance",
      "Ventes au-delà du rayon configuré exclues.",
    ],
    [
      "excludedSubject",
      "subject_excluded",
      "Lignes correspondant probablement au bien sujet exclues.",
    ],
    [
      "incompatibleType",
      "incompatible_type",
      "Types de local incompatibles exclus.",
    ],
    [
      "incompatibleNature",
      "incompatible_nature",
      "Mutations autres que des ventes conclues exclues.",
    ],
  ];
  for (const [stat, code, message] of warningMessages) {
    if (stats[stat] > 0) addWarning(warnings, code, message, stats[stat]);
  }
  if (stats.multiLotGroups > 0) {
    addWarning(
      warnings,
      "multi_lot_deduplicated",
      "Mutations multi-lots regroupées par id_mutation et numero_disposition ; chaque valeur foncière n’est comptée qu’une fois.",
      stats.multiLotGroups,
    );
  }
  if (stats.contradictoryPrices > 0) {
    addWarning(
      warnings,
      "contradictory_prices",
      "Des groupes contiennent des prix contradictoires ; toutes les observations restent visibles.",
      stats.contradictoryPrices,
    );
  }
  if (stats.missingSurface > 0) {
    addWarning(
      warnings,
      "surface_carrez_not_substituted",
      "Les surfaces Carrez ne sont jamais mélangées aux surfaces réelles bâties.",
      stats.missingSurface,
    );
  }
  addWarning(
    warnings,
    "approximate_parcel_distance",
    "Les distances sont approximatives : les coordonnées DVF désignent le centre de la parcelle, pas l’adresse exacte.",
  );
  if (comparables.length < 3) {
    addWarning(
      warnings,
      "insufficient_comparables",
      `Seulement ${comparables.length} comparable(s) pertinent(s) ; la liste n’est pas complétée avec des biens moins pertinents.`,
    );
  }

  return {
    comparables,
    warnings: Array.from(warnings.values()),
    confidence: confidenceFor(scored, subject, warnings, today, profile),
  };
}
