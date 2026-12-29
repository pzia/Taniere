import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmptyResults } from "../src/components/EmptyResults";
import { Modal, restoreModalFocus } from "../src/components/Modal";
import { Tabs } from "../src/components/Tabs";
import { ViewSwitcher } from "../src/components/ViewSwitcher";
import {
  normalizeViewForViewport,
  parseViewPreference,
} from "../src/preferences";
import {
  FOCUS_INNER_COLOR,
  FOCUS_OUTER_COLOR,
  contrastRatio,
  emptyResultKind,
  nextTabIndex,
  trappedFocusIndex,
} from "../src/shared/ux";
import type { EmptyResultKind } from "../src/shared/ux";

describe("préférences de vue adaptatives", () => {
  it("choisit la liste sur mobile et la vue partagée sur grand écran", () => {
    expect(parseViewPreference(null, true)).toBe("list");
    expect(parseViewPreference(null, false)).toBe("split");
    expect(normalizeViewForViewport("split", true)).toBe("list");
    expect(normalizeViewForViewport("split", false)).toBe("split");
  });

  it("conserve une vue explicite sans conserver la configuration", () => {
    expect(parseViewPreference('{"view":"map"}', true)).toBe("map");
    expect(parseViewPreference('{"view":"split"}', true)).toBe("list");
    expect(parseViewPreference('{"view":"settings"}', false)).toBe("split");
    expect(parseViewPreference("invalide", true)).toBe("list");
  });

  it("expose les vues mobile et desktop avec leur état actif", () => {
    const mobile = renderToStaticMarkup(
      createElement(ViewSwitcher, {
        view: "list",
        mobile: true,
        onChange: () => undefined,
      }),
    );
    expect(mobile).toContain("Liste");
    expect(mobile).toContain("Carte");
    expect(mobile).not.toContain("Liste + carte");
    expect(mobile).toContain('aria-pressed="true"');

    const desktop = renderToStaticMarkup(
      createElement(ViewSwitcher, {
        view: "split",
        mobile: false,
        onChange: () => undefined,
      }),
    );
    expect(desktop).toContain("Liste + carte");
    expect(desktop).toContain('aria-pressed="true"');
  });
});

describe("états vides actionnables", () => {
  it("distingue base vide, filtres sans résultat et non-candidats", () => {
    expect(emptyResultKind(0, 0, 0, true)).toBe("empty-database");
    expect(emptyResultKind(4, 2, 0, true)).toBe("no-matches");
    expect(emptyResultKind(4, 0, 0, true)).toBe("non-candidates");
    expect(emptyResultKind(4, 0, 0, false)).toBe("no-matches");
    expect(emptyResultKind(4, 2, 1, true)).toBeNull();
  });

  it.each([
    ["empty-database", "Aucun bien enregistré", "Nouveau bien"],
    [
      "no-matches",
      "Aucun résultat pour ces filtres",
      "Réinitialiser les filtres",
    ],
    [
      "non-candidates",
      "Tous les biens sont masqués par le filtre candidat",
      "Inclure les non-candidats",
    ],
  ] as Array<[EmptyResultKind, string, string]>)(
    "rend %s avec une seule action principale",
    (kind, title, action) => {
      const markup = renderToStaticMarkup(
        createElement(EmptyResults, {
          kind,
          onCreate: () => undefined,
          onReset: () => undefined,
          onIncludeNonCandidates: () => undefined,
        }),
      );
      expect(markup).toContain(title);
      expect(markup).toContain(action);
      expect(markup).toContain('aria-live="polite"');
      expect(markup).not.toContain("(0)");
      expect(markup.match(/<button/g)).toHaveLength(1);
    },
  );
});

describe("accessibilité clavier", () => {
  it("calcule la navigation circulaire et les extrêmes des onglets", () => {
    expect(nextTabIndex("ArrowRight", 2, 3)).toBe(0);
    expect(nextTabIndex("ArrowLeft", 0, 3)).toBe(2);
    expect(nextTabIndex("Home", 2, 3)).toBe(0);
    expect(nextTabIndex("End", 0, 3)).toBe(2);
    expect(nextTabIndex("Enter", 0, 3)).toBeNull();
  });

  it("piège le focus aux deux extrémités sans bloquer le parcours interne", () => {
    expect(trappedFocusIndex("Tab", 2, 3, false)).toBe(0);
    expect(trappedFocusIndex("Tab", 0, 3, true)).toBe(2);
    expect(trappedFocusIndex("Tab", 1, 3, false)).toBeNull();
    expect(trappedFocusIndex("Tab", -1, 3, false)).toBe(0);
  });

  it("expose la sémantique tablist et tab avec un seul onglet tabbable", () => {
    const markup = renderToStaticMarkup(
      createElement(Tabs<string>, {
        idPrefix: "fiche",
        label: "Sections",
        items: [
          { id: "general", label: "Général" },
          { id: "listings", label: "Annonces" },
        ],
        value: "general",
        onChange: () => undefined,
      }),
    );
    expect(markup).toContain('role="tablist"');
    expect(markup.match(/role="tab"/g)).toHaveLength(2);
    expect(markup).toContain('aria-selected="true"');
    expect(markup).toContain('aria-selected="false"');
    expect(markup).toContain('tabindex="0"');
    expect(markup).toContain('tabindex="-1"');
    expect(markup).toContain('aria-controls="fiche-panel"');
  });

  it("expose une modale labelled et focusable", () => {
    const markup = renderToStaticMarkup(
      createElement(Modal, {
        labelledBy: "titre-test",
        onClose: () => undefined,
        children: createElement("h2", { id: "titre-test" }, "Titre"),
      }),
    );
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-modal="true"');
    expect(markup).toContain('aria-labelledby="titre-test"');
    expect(markup).toContain('tabindex="-1"');
  });

  it("restaure le déclencheur connecté ou le marqueur de repli", () => {
    let triggerFocus = 0;
    let fallbackFocus = 0;
    const fallback = () => {
      fallbackFocus += 1;
    };
    const connected = {
      isConnected: true,
      tabIndex: 0,
      focus: () => {
        triggerFocus += 1;
      },
    } as HTMLElement;
    restoreModalFocus(connected, fallback);
    expect(triggerFocus).toBe(1);
    expect(fallbackFocus).toBe(0);

    const disconnected = {
      isConnected: false,
      tabIndex: 0,
      focus: () => {
        triggerFocus += 1;
      },
    } as HTMLElement;
    restoreModalFocus(disconnected, fallback);
    restoreModalFocus(null, fallback);
    restoreModalFocus(
      { isConnected: true, tabIndex: -1 } as HTMLElement,
      fallback,
    );
    expect(triggerFocus).toBe(1);
    expect(fallbackFocus).toBe(3);
  });

  it("garantit un anneau de focus contrasté sur les fonds courants", () => {
    for (const background of [
      "#ffffff",
      "#f3f6f4",
      "#f7f9f8",
      "#0c211b",
      "#17322d",
    ]) {
      const best = Math.max(
        contrastRatio(FOCUS_INNER_COLOR, background),
        contrastRatio(FOCUS_OUTER_COLOR, background),
      );
      expect(best).toBeGreaterThanOrEqual(3);
    }
  });
});

describe("fondations CSS responsive", () => {
  it("ne réintroduit ni largeur minimale ni positions sticky codées en dur", async () => {
    const css = await readFile(
      new URL("../src/styles.css", import.meta.url),
      "utf8",
    );
    expect(css).not.toMatch(/min-width:\s*360px/);
    expect(css).not.toMatch(/top:\s*(79|74)px/);
    expect(css).toMatch(
      /\.global-message button\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px;/s,
    );
    expect(css).toMatch(/:focus-visible\s*\{[^}]*--focus-outer/s);
    expect(css).toMatch(/\.form-actions\s*\{[^}]*position:\s*sticky/s);
  });
});
