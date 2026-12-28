import { readFile } from "node:fs/promises";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { EmptyResults } from "../src/components/EmptyResults";
import { ExportDialog } from "../src/components/ExportDialog";
import type { EmptyResultKind } from "../src/shared/ux";

describe("états vides partagés par la liste et l’export", () => {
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
    "remplace les actions d’export par la reprise %s",
    (kind, title, action) => {
      const markup = renderToStaticMarkup(
        createElement(ExportDialog, {
          properties: [],
          emptyKind: kind,
          onEmptyAction: () => undefined,
          onClose: () => undefined,
        }),
      );
      expect(markup).toContain(title);
      expect(markup).toContain(action);
      expect(markup).toContain('aria-live="polite"');
      expect(markup).toContain("Les adresses seront visibles");
      expect(markup).not.toContain("export-preview");
      expect(markup).not.toContain("Copier");
      expect(markup).not.toContain("Télécharger");
      expect(markup).not.toContain("Envoyer vers");
      expect(markup.match(/class="primary"/g)).toHaveLength(1);
      expect(markup.match(/<button/g)).toHaveLength(2);
    },
  );

  it("génère des identifiants ARIA distincts pour deux états simultanés", () => {
    const markup = renderToStaticMarkup(
      createElement(
        Fragment,
        null,
        createElement(EmptyResults, {
          kind: "empty-database",
          onCreate: () => undefined,
          onReset: () => undefined,
          onIncludeNonCandidates: () => undefined,
        }),
        createElement(EmptyResults, {
          kind: "no-matches",
          onCreate: () => undefined,
          onReset: () => undefined,
          onIncludeNonCandidates: () => undefined,
        }),
      ),
    );
    const ids = Array.from(
      markup.matchAll(/<h2 id="([^"]+)"/g),
      (match) => match[1],
    );
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) {
      expect(markup).toContain(`aria-labelledby="${id}"`);
    }
  });

  it("transmet le même état à l’export sans doubler l’annonce derrière la modale", async () => {
    const source = await readFile(
      new URL("../src/App.tsx", import.meta.url),
      "utf8",
    );
    expect(source).toContain("emptyKind && !loading && !showExport");
    expect(source).toContain("emptyKind={emptyKind}");
    expect(source).toContain("onEmptyAction={() => {");
  });
});
