import type { TravelEstimation } from "./types";

export const DEFAULT_TRAVEL_CONTEXT = "businessday_0800_fr";
export const TRAVEL_TIME_ZONE = "Europe/Paris";
export const FRENCH_HOLIDAY_CALENDAR_VERSION = "fr-paris-gregorian-v1";
export const BUSINESSDAY_RULE_VERSION = "next-businessday-0800-v1";

export interface TravelEngineVersions {
  engine_version: string | null;
  gtfs_version: string | null;
  osm_version: string | null;
}

export const EMPTY_TRAVEL_ENGINE_VERSIONS: TravelEngineVersions = {
  engine_version: null,
  gtfs_version: null,
  osm_version: null,
};

export function travelEngineVersions(env: {
  PRIM_ENGINE_VERSION?: string;
  PRIM_GTFS_VERSION?: string;
  PRIM_OSM_VERSION?: string;
}): TravelEngineVersions {
  const clean = (value: string | undefined) => value?.trim() || null;
  return {
    engine_version: clean(env.PRIM_ENGINE_VERSION),
    gtfs_version: clean(env.PRIM_GTFS_VERSION),
    osm_version: clean(env.PRIM_OSM_VERSION),
  };
}

const parisFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: TRAVEL_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function parisParts(date: Date) {
  const values = Object.fromEntries(
    parisFormatter.formatToParts(date).map((part) => [part.type, part.value]),
  ) as Record<string, string>;
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function addDays(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

function frenchHolidays(year: number): Set<string> {
  const holidays = new Set(
    [
      "01-01",
      "05-01",
      "05-08",
      "07-14",
      "08-15",
      "11-01",
      "11-11",
      "12-25",
    ].map((date) => `${year}-${date}`),
  );
  const easter = easterSunday(year);
  for (const offset of [1, 39, 50]) holidays.add(addDays(easter, offset));
  return holidays;
}

export function isFrenchBusinessDay(dateKey: string): boolean {
  const day = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return (
    day >= 1 &&
    day <= 5 &&
    !frenchHolidays(Number(dateKey.slice(0, 4))).has(dateKey)
  );
}

function paris0800(dateKey: string): Date {
  const target = Date.parse(`${dateKey}T08:00:00Z`);
  let timestamp = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const local = parisParts(new Date(timestamp));
    const represented = Date.parse(
      `${local.date}T${pad(local.hour)}:${pad(local.minute)}:${pad(local.second)}Z`,
    );
    const correction = target - represented;
    timestamp += correction;
    if (correction === 0) break;
  }
  return new Date(timestamp);
}

export function nextFrenchBusinessDayAt0800(at: Date): Date {
  if (!Number.isFinite(at.getTime())) throw new RangeError("Date invalide");
  const local = parisParts(at);
  let dateKey = local.date;
  if (!isFrenchBusinessDay(dateKey) || local.hour >= 8) {
    dateKey = addDays(dateKey, 1);
  }
  while (!isFrenchBusinessDay(dateKey)) dateKey = addDays(dateKey, 1);
  return paris0800(dateKey);
}

export function travelRequestedAt(contextKey: string, at: Date): string | null {
  return contextKey === DEFAULT_TRAVEL_CONTEXT
    ? nextFrenchBusinessDayAt0800(at).toISOString()
    : null;
}

export function travelContextMetadata(contextKey: string) {
  return contextKey === DEFAULT_TRAVEL_CONTEXT
    ? {
        time_zone: TRAVEL_TIME_ZONE,
        calendar_version: FRENCH_HOLIDAY_CALENDAR_VERSION,
        rule_version: BUSINESSDAY_RULE_VERSION,
      }
    : {
        time_zone: null,
        calendar_version: null,
        rule_version: null,
      };
}

export function estimationMatchesTravelContext(
  estimation: TravelEstimation | undefined,
  contextKey: string,
  versions: Readonly<TravelEngineVersions> = EMPTY_TRAVEL_ENGINE_VERSIONS,
  at = new Date(),
  requestedAt?: string | null,
): boolean {
  if (contextKey !== DEFAULT_TRAVEL_CONTEXT) return true;
  if (!estimation) return false;
  const metadata = travelContextMetadata(contextKey);
  const expectedRequestedAt =
    requestedAt === undefined ? travelRequestedAt(contextKey, at) : requestedAt;
  return (
    expectedRequestedAt !== null &&
    estimation.requested_at === expectedRequestedAt &&
    estimation.time_zone === metadata.time_zone &&
    estimation.calendar_version === metadata.calendar_version &&
    estimation.rule_version === metadata.rule_version &&
    estimation.engine_version === versions.engine_version &&
    estimation.gtfs_version === versions.gtfs_version &&
    estimation.osm_version === versions.osm_version
  );
}
