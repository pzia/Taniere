import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LocationPanel } from "../src/components/LocationPanel";
import { PropertyCard } from "../src/components/PropertyCard";
import { PropertyMapSummary } from "../src/components/PropertyMapSummary";
import { SettingsPanel, TravelSection } from "../src/components/SettingsPanel";
import { exportProperties, shareProperties } from "../src/shared/export";
import {
  travelEstimationDiagnostic,
  travelEstimationSummary,
} from "../src/shared/property-summary";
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
    time_zone: "Europe/Paris",
    calendar_version: "fr-test-v1",
    rule_version: "businessday-test-v1",
    engine_version: "v2.11.4",
    gtfs_version: "gtfs-54e6d4dd",
    osm_version: "osm-8f29d21e",
    data_valid_from: "2026-12-25T00:00:00Z",
    data_valid_until: "2027-01-26T23:59:59Z",
  },
};

describe("restitution des estimations théoriques", () => {
  it("sépare le résumé utilisateur du diagnostic technique complet", () => {
    const summary = travelEstimationSummary(travel);
    expect(summary).toContain("Estimation théorique");
    expect(summary).toContain("Validité des horaires jusqu’au");
    expect(summary).not.toContain("motis");
    expect(summary).not.toContain("v2.11.4");
    expect(summary).not.toContain("contexte");

    const diagnostic = travelEstimationDiagnostic(travel);
    expect(diagnostic).toContain("Fournisseur MOTIS");
    expect(diagnostic).toContain("theoretical");
    expect(diagnostic).toContain("contexte");
    expect(diagnostic).toContain("fuseau Europe/Paris");
    expect(diagnostic).toContain("calendrier fr-test-v1");
    expect(diagnostic).toContain("règle businessday-test-v1");
    expect(diagnostic).toContain("moteur v2.11.4");
    expect(diagnostic).toContain("GTFS gtfs-54e6d4dd");
    expect(diagnostic).toContain("OSM osm-8f29d21e");
    expect(diagnostic).toContain("validité jusqu’au");
  });

  it("masque le contexte technique des cartes, de la carte et des exports", () => {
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
    const shared = shareProperties([property], "https://taniere.test");
    for (const output of [card, map, exported, shared]) {
      expect(output).toContain("30 min");
      expect(output).toContain("Estimation théorique");
      expect(output).not.toContain("PRIM");
      expect(output).not.toContain("motis");
      expect(output).not.toContain("MOTIS");
      expect(output).not.toContain("v2.11.4");
      expect(output).not.toContain("gtfs-54e6d4dd");
      expect(output).not.toContain("osm-8f29d21e");
      expect(output).not.toContain("contexte");
      expect(output).not.toContain("fr-test-v1");
      expect(output).not.toContain("businessday-test-v1");
      expect(output).not.toContain("08:30");
      expect(output).not.toContain("note privée");
      expect(output).not.toContain("note agent privée");
    }
  });

  it("conserve le diagnostic complet dans une section technique repliée", () => {
    const property = {
      ...propertyFactory({ travel: [travel] }),
      locations: [],
      photos: [],
      comments: [],
      listing_observations: [],
      merge_proposals: [],
    };
    const markup = renderToStaticMarkup(
      createElement(LocationPanel, {
        property,
        onChanged: () => undefined,
      }),
    );
    expect(markup).toContain("Diagnostic des temps de trajet");
    expect(markup).toContain("technical-details");
    expect(markup).toContain("Fournisseur MOTIS");
    expect(markup).toContain("moteur v2.11.4");
    expect(markup).toContain("GTFS gtfs-54e6d4dd");
    expect(markup).toContain("calendrier fr-test-v1");
    expect(markup).toContain("contexte");
  });

  it("traduit les erreurs de calcul sans exposer le jargon fournisseur", () => {
    const property = propertyFactory({
      travel: [
        {
          ...travel,
          duration_seconds: null,
          estimation: undefined,
          error_code: "prim_quota",
          error: "PRIM quota exceeded",
        },
      ],
    });
    const markup = renderToStaticMarkup(
      createElement(PropertyCard, {
        property,
        selected: false,
        onSelect: () => undefined,
        onOpen: () => undefined,
      }),
    );
    expect(markup).toContain("quota de calcul atteint");
    expect(markup).not.toContain("prim_quota");
    expect(markup).not.toContain("PRIM quota");
  });

  it("présente la configuration PRIM sans onglet MOTIS", () => {
    const jobs = [
      {
        id: "job-context",
        location_id: "location-context",
        destination_id: "destination-context",
        destination_version: 1,
        context_key: "businessday_0800_fr",
        provider_key: "prim:base_schedule",
        status: "pending" as const,
        attempts: 0,
        last_error: null,
        created_at: "2027-01-05T06:00:00.000Z",
        updated_at: "2027-01-05T06:00:00.000Z",
        sent_at: null,
        requested_at: "2027-01-05T07:00:00.000Z",
      },
    ];
    const markup = renderToStaticMarkup(
      createElement(SettingsPanel, {
        statuses: [],
        definitions: [],
        destinations: [],
        jobs,
        onReferenceChanged: () => undefined,
        onClose: () => undefined,
      }),
    );
    const travelMarkup = renderToStaticMarkup(
      createElement(TravelSection, { jobs, onChanged: () => undefined }),
    );
    expect(markup).toContain("Clé PRIM");
    expect(markup).not.toContain("BAN + Géoplateforme + MOTIS");
    expect(travelMarkup).toContain("Recalculer au prochain jour ouvré à 08:00");
    expect(travelMarkup).toContain("Départ demandé");
    expect(travelMarkup).toContain("businessday_0800_fr");
  });
});
