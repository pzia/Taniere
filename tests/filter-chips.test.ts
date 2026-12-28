import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  FilterBar,
  FilterEditor,
  prepareFilters,
} from "../src/components/FilterBar";
import {
  appliedFilterChips,
  defaultPropertyFilters,
  removeFilterChip,
} from "../src/shared/filter-chips";
import type {
  Destination,
  MetadataDefinition,
  PropertyFilters,
  Status,
} from "../src/shared/types";

const destination: Destination = {
  id: "destination-1",
  name: "Collège",
  name_key: "college",
  address_label: "1 rue du Collège, Paris",
  latitude: 48.85,
  longitude: 2.35,
  active: true,
  version: 1,
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const inactiveDestination = {
  ...destination,
  id: "destination-2",
  name: "Ancienne destination",
  active: false,
};

const status: Status = {
  code: "to_visit",
  label: "À visiter",
  color: "#177245",
  sort_order: 1,
  is_candidate: true,
  active: true,
};

const definition: MetadataDefinition = {
  key: "storage.cellar",
  value_type: "boolean",
  unit: null,
  filterable: true,
  state: "active",
  enum_values: null,
  author: "user",
  created_at: "2026-01-01T00:00:00.000Z",
  updated_at: "2026-01-01T00:00:00.000Z",
};

const inactiveDefinition = {
  ...definition,
  key: "bathroom.type",
  state: "proposed" as const,
};

const applied: PropertyFilters = {
  candidates_only: false,
  status_code: "to_visit",
  min_price_eur: 500_000,
  min_bedrooms: 0,
  bedrooms_status: "unknown",
  metadata: { "storage.cellar": true },
  destination_limits: [{ destination_id: destination.id, max_seconds: 1800 }],
  travel_context: "base_schedule",
  sort: "price_asc",
};

const props = {
  destinations: [destination, inactiveDestination],
  statuses: [status],
  definitions: [definition, inactiveDefinition],
  savedFilters: [],
  onApply: () => undefined,
  onSave: () => undefined,
};

describe("pastilles de filtres appliqués", () => {
  it("couvre tous les critères et supprime chaque pastille sans muter l’original", () => {
    const chips = appliedFilterChips(
      applied,
      props.destinations,
      props.statuses,
      props.definitions,
    );
    expect(chips).toHaveLength(9);
    expect(chips.map((chip) => chip.label)).toEqual(
      expect.arrayContaining([
        "Non-candidats inclus",
        "Statut : À visiter",
        "Prix min : 500 000 €",
        "Chambres min : 0",
        "Chambres : inconnu",
        "Cave : Oui",
        "Collège : moins de 30 min",
        "Contexte horaire : base_schedule",
        "Tri : Prix croissant",
      ]),
    );
    const snapshot = JSON.stringify(applied);
    for (const chip of chips) {
      const next = removeFilterChip(applied, chip.id);
      expect(next).not.toBe(applied);
      expect(
        appliedFilterChips(
          next,
          props.destinations,
          props.statuses,
          props.definitions,
        ).some((candidate) => candidate.id === chip.id),
      ).toBe(false);
    }
    expect(JSON.stringify(applied)).toBe(snapshot);
  });

  it("supprime les conteneurs vides et ne crée aucune pastille par défaut", () => {
    const withoutMetadata = removeFilterChip(
      applied,
      "metadata:storage.cellar",
    );
    expect(withoutMetadata.metadata).toBeUndefined();
    const withoutDestination = removeFilterChip(
      applied,
      `destination:${destination.id}`,
    );
    expect(withoutDestination.destination_limits).toEqual([]);
    expect(
      appliedFilterChips(
        defaultPropertyFilters(),
        props.destinations,
        props.statuses,
        props.definitions,
      ),
    ).toEqual([]);
  });

  it("prepare un brouillon avec seulement les références actives sans le modifier", () => {
    const draft: PropertyFilters = {
      ...applied,
      destination_limits: [
        ...applied.destination_limits,
        { destination_id: inactiveDestination.id, max_seconds: 600 },
      ],
      metadata: { "storage.cellar": true, "bathroom.type": "douche" },
    };
    const prepared = prepareFilters(
      draft,
      props.destinations,
      props.definitions,
    );
    expect(prepared.destination_limits).toEqual(applied.destination_limits);
    expect(prepared.metadata).toEqual({ "storage.cellar": true });
    expect(draft.destination_limits).toHaveLength(2);
    expect(draft.metadata).toEqual({
      "storage.cellar": true,
      "bathroom.type": "douche",
    });
  });
});

describe("présentation et état initial des filtres", () => {
  it("replie le panneau desktop et groupe les critères avancés", () => {
    const markup = renderToStaticMarkup(
      createElement(FilterBar, { ...props, filters: applied }),
    );
    expect(markup).toContain('<details class="filter-bar">');
    expect(markup).toContain('<details class="advanced-filters">');
    expect(markup).toContain("Filtres actifs · 9");
    expect(markup).toContain("Filtres appliqués");
    expect(markup).toContain("Retirer le filtre Prix min");
    expect(markup).toContain("Enregistrer le filtre appliqué");
    expect(markup).toContain("Minimum inclus");
    const essential = markup.indexOf("Prix min (€)");
    const destinations = markup.indexOf("Destinations —");
    const sort = markup.indexOf(">Tri<select");
    const advanced = markup.indexOf(">Filtres avancés</summary>");
    const service = markup.indexOf("Chambres de service min");
    expect(essential).toBeGreaterThanOrEqual(0);
    expect(destinations).toBeGreaterThan(essential);
    expect(sort).toBeGreaterThan(destinations);
    expect(advanced).toBeGreaterThan(sort);
    expect(service).toBeGreaterThan(advanced);
  });

  it("présente un déclencheur mobile replié sans modale initiale", () => {
    const markup = renderToStaticMarkup(
      createElement(FilterBar, { ...props, filters: applied, mobile: true }),
    );
    expect(markup).toContain("filter-mobile-trigger");
    expect(markup).toContain('aria-expanded="false"');
    expect(markup).not.toContain('role="dialog"');
    expect(markup).toContain("Filtres actifs · 9");
    const hidden = renderToStaticMarkup(
      createElement(FilterBar, { ...props, filters: applied, hidden: true }),
    );
    expect(hidden).toContain('<div class="filter-area" hidden="">');
  });

  it("rend Annuler et Appliquer dans les actions collantes mobiles", () => {
    const markup = renderToStaticMarkup(
      createElement(FilterEditor, {
        draft: defaultPropertyFilters(),
        setDraft: () => undefined,
        applied: defaultPropertyFilters(),
        destinations: [],
        statuses: [],
        definitions: [],
        savedFilters: [],
        advancedOpen: false,
        setAdvancedOpen: () => undefined,
        filterName: "",
        setFilterName: () => undefined,
        busy: false,
        mobile: true,
        onApply: () => undefined,
        onCancel: () => undefined,
        onReset: () => undefined,
        onLoad: () => undefined,
        onSave: () => undefined,
      }),
    );
    expect(markup).toContain("button-row form-actions");
    expect(markup).toContain(">Annuler</button>");
    expect(markup).toContain("Appliquer aux liste, carte et export");
  });

  it("conserve le composant filtre monté pendant Configuration", async () => {
    const source = await readFile(
      new URL("../src/App.tsx", import.meta.url),
      "utf8",
    );
    expect(source).not.toContain("key={filterKey}");
    expect(source).toContain('hidden={activeView === "settings"}');
    expect(source).toContain("mobile={mobileViewport}");
  });
});
