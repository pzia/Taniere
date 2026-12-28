import { describe, expect, it } from "vitest";
import {
  BUSINESSDAY_RULE_VERSION,
  DEFAULT_TRAVEL_CONTEXT,
  FRENCH_HOLIDAY_CALENDAR_VERSION,
  TRAVEL_TIME_ZONE,
  estimationMatchesTravelContext,
  isFrenchBusinessDay,
  nextFrenchBusinessDayAt0800,
  travelContextMetadata,
  travelEngineVersions,
  travelRequestedAt,
} from "../src/shared/travel-context";
import type { TravelEstimation } from "../src/shared/types";

const versions = {
  engine_version: "engine-v1",
  gtfs_version: "gtfs-v1",
  osm_version: null,
};

function estimation(
  overrides: Partial<TravelEstimation> = {},
): TravelEstimation {
  return {
    provider: "prim",
    schedule_type: "base_schedule",
    requested_at: "2027-01-05T07:00:00.000Z",
    time_zone: TRAVEL_TIME_ZONE,
    calendar_version: FRENCH_HOLIDAY_CALENDAR_VERSION,
    rule_version: BUSINESSDAY_RULE_VERSION,
    ...versions,
    data_valid_from: null,
    data_valid_until: null,
    ...overrides,
  };
}

describe("prochain jour ouvré français à 08:00", () => {
  it("utilise le même jour avant 08:00 et le jour suivant à partir de 08:00", () => {
    expect(
      nextFrenchBusinessDayAt0800(
        new Date("2027-01-05T06:30:00.000Z"),
      ).toISOString(),
    ).toBe("2027-01-05T07:00:00.000Z");
    expect(
      nextFrenchBusinessDayAt0800(
        new Date("2027-01-05T07:00:00.000Z"),
      ).toISOString(),
    ).toBe("2027-01-06T07:00:00.000Z");
    expect(
      nextFrenchBusinessDayAt0800(
        new Date("2027-07-05T05:30:00.000Z"),
      ).toISOString(),
    ).toBe("2027-07-05T06:00:00.000Z");
  });

  it("exclut les week-ends et le lundi férié jusqu’au mardi", () => {
    expect(
      nextFrenchBusinessDayAt0800(
        new Date("2026-04-03T07:00:00.000Z"),
      ).toISOString(),
    ).toBe("2026-04-07T06:00:00.000Z");
    expect(
      nextFrenchBusinessDayAt0800(
        new Date("2026-04-04T10:00:00.000Z"),
      ).toISOString(),
    ).toBe("2026-04-07T06:00:00.000Z");
    expect(isFrenchBusinessDay("2026-04-06")).toBe(false);
    expect(isFrenchBusinessDay("2026-04-07")).toBe(true);
  });

  it("exclut les fêtes fixes et les fêtes mobiles du calendrier de Paris", () => {
    expect(isFrenchBusinessDay("2026-07-14")).toBe(false);
    expect(isFrenchBusinessDay("2026-12-25")).toBe(false);
    expect(isFrenchBusinessDay("2027-05-06")).toBe(false);
    expect(isFrenchBusinessDay("2027-05-17")).toBe(false);
    expect(
      nextFrenchBusinessDayAt0800(
        new Date("2026-07-13T07:00:00.000Z"),
      ).toISOString(),
    ).toBe("2026-07-15T06:00:00.000Z");
  });

  it("expose une règle et un calendrier versionnés", () => {
    expect(
      travelRequestedAt(
        DEFAULT_TRAVEL_CONTEXT,
        new Date("2027-01-05T06:30:00Z"),
      ),
    ).toBe("2027-01-05T07:00:00.000Z");
    expect(
      travelRequestedAt("default", new Date("2027-01-05T06:30:00Z")),
    ).toBeNull();
    expect(travelContextMetadata(DEFAULT_TRAVEL_CONTEXT)).toEqual({
      time_zone: "Europe/Paris",
      calendar_version: FRENCH_HOLIDAY_CALENDAR_VERSION,
      rule_version: BUSINESSDAY_RULE_VERSION,
    });
  });
});

describe("correspondance exacte du contexte de cache", () => {
  it("accepte uniquement la même date, le même calendrier et les mêmes versions", () => {
    const at = new Date("2027-01-05T06:30:00.000Z");
    const cached = estimation();
    expect(
      estimationMatchesTravelContext(
        cached,
        DEFAULT_TRAVEL_CONTEXT,
        versions,
        at,
      ),
    ).toBe(true);
    expect(
      estimationMatchesTravelContext(
        estimation({ requested_at: "2027-01-04T07:00:00.000Z" }),
        DEFAULT_TRAVEL_CONTEXT,
        versions,
        at,
      ),
    ).toBe(false);
    expect(
      estimationMatchesTravelContext(
        estimation({ calendar_version: "ancien-calendrier" }),
        DEFAULT_TRAVEL_CONTEXT,
        versions,
        at,
      ),
    ).toBe(false);
    expect(
      estimationMatchesTravelContext(
        cached,
        DEFAULT_TRAVEL_CONTEXT,
        { ...versions, gtfs_version: "gtfs-v2" },
        at,
      ),
    ).toBe(false);
    expect(
      estimationMatchesTravelContext(
        undefined,
        DEFAULT_TRAVEL_CONTEXT,
        versions,
        at,
      ),
    ).toBe(false);
  });

  it("invalide la veille à partir de 08:00 et normalise les versions vides", () => {
    const cached = estimation();
    expect(
      estimationMatchesTravelContext(
        cached,
        DEFAULT_TRAVEL_CONTEXT,
        versions,
        new Date("2027-01-05T06:30:00.000Z"),
      ),
    ).toBe(true);
    expect(
      estimationMatchesTravelContext(
        cached,
        DEFAULT_TRAVEL_CONTEXT,
        versions,
        new Date("2027-01-05T07:00:00.000Z"),
      ),
    ).toBe(false);
    expect(
      travelEngineVersions({
        PRIM_ENGINE_VERSION: " engine-v1 ",
        PRIM_GTFS_VERSION: "",
        PRIM_OSM_VERSION: "  ",
      }),
    ).toEqual({
      engine_version: "engine-v1",
      gtfs_version: null,
      osm_version: null,
    });
  });
});
