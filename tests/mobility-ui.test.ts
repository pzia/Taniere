import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PropertyCard } from "../src/components/PropertyCard";
import { PropertyMapSummary } from "../src/components/PropertyMapSummary";
import { SettingsPanel } from "../src/components/SettingsPanel";
import { exportProperties } from "../src/shared/export";
import { travelEstimationSummary } from "../src/shared/property-summary";
import type { TravelDestination } from "../src/shared/types";
import { propertyFactory } from "./helpers";

const travel: TravelDestination = {
  context_key: "default",
  destination_id: "destination-1",
  name: "Travail",
  destination_version: 1,
  active: true,
  included: true,
  filtered: true,
  max_seconds: 3600,
  duration_seconds: 1800,
  best_mode: "transit",
  distance_m: null,
  partial: false,
  approximate: false,
  uncertainty_radius_m: null,
  threshold_passed: true,
  error: null,
  estimation: {
    provider: "motis",
    schedule_type: "theoretical",
    requested_at: "2027-01-05T08:30:00Z",
    engine_version: "v2.11.4",
    gtfs_version: "gtfs-54e6d4dd",
    osm_version: "osm-8f29d21e",
    data_valid_from: "2026-12-25T00:00:00Z",
    data_valid_until: "2027-01-26T23:59:59Z",
  },
};

describe("restitution des estimations théoriques", () => {
  it("affiche le contexte, les versions et la validité", () => {
    const summary = travelEstimationSummary(travel);
    expect(summary).toContain(
      "Estimation théorique basée sur les horaires planifiés",
    );
    expect(summary).toContain("moteur v2.11.4");
    expect(summary).toContain("GTFS gtfs-54e6d4dd");
    expect(summary).toContain("OSM osm-8f29d21e");
    expect(summary).toContain("validité jusqu’au");
  });

  it("conserve ces métadonnées dans les cartes, la carte et les exports", () => {
    const property = propertyFactory({
      travel: [travel],
      user_notes: "note privée",
      agent_notes: "note agent privée",
    });
    const card = renderToStaticMarkup(
      createElement(PropertyCard, {
        property,
        selected: false,
        onSelect: () => undefined,
        onOpen: () => undefined,
      }),
    );
    const map = renderToStaticMarkup(
      createElement(PropertyMapSummary, {
        property,
        onOpen: () => undefined,
      }),
    );
    const exported = exportProperties([property]);
    for (const output of [card, map, exported]) {
      expect(output).toContain(
        "Estimation théorique basée sur les horaires planifiés",
      );
      expect(output).toContain("v2.11.4");
      expect(output).toContain("gtfs-54e6d4dd");
      expect(output).not.toContain("note privée");
      expect(output).not.toContain("note agent privée");
    }
  });

  it("présente la mobilité sans demander une clé PRIM dans le mode BAN/MOTIS", () => {
    const markup = renderToStaticMarkup(
      createElement(SettingsPanel, {
        statuses: [],
        definitions: [],
        destinations: [],
        jobs: [],
        onReferenceChanged: () => undefined,
        onClose: () => undefined,
      }),
    );
    expect(markup).toContain("Mobilité");
    expect(markup).not.toContain("Clé PRIM");
  });
});
