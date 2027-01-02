import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const [initial, addendum, readme, deployment] = await Promise.all([
  read("docs/specifications/recherche-immobiliere-paris.md"),
  read("docs/specifications/addendum-2026-12-28.md"),
  read("README.md"),
  read("docs/deployment.md"),
]);

const required = [
  [
    initial,
    "**Version :** 0.7 — archive historique",
    "statut historique de la spécification initiale",
  ],
  [
    initial,
    "## Contrat applicable — API/docs 1.13.2",
    "contrat courant 1.13.2",
  ],
  [initial, "`bedrooms` est nullable", "chambres nullable"],
  [initial, "`listing_observations`", "observations sourcées"],
  [initial, "non destructive", "fusions non destructives"],
  [
    initial,
    "GitHub Actions exécute uniquement la CI en lecture seule",
    "absence de déploiement GitHub Actions",
  ],
  [addendum, "`bedrooms` est nullable", "règle des chambres dans l’addendum"],
  [addendum, "`property_merge_proposals`", "règle des fusions dans l’addendum"],
  [
    addendum,
    "## 13. Partage ciblé et permaliens",
    "partage ciblé dans l’addendum",
  ],
  [
    addendum,
    "## 14. Administration proposée des actions métiers",
    "administration proposée des actions dans l’addendum",
  ],
  [
    addendum,
    "## 15. Détection des photos d’annonces",
    "détection des photos d’annonces dans l’addendum",
  ],
  [addendum, "## 16. Jour ouvré à 08:00", "jour ouvré à 08:00 dans l’addendum"],
  [
    addendum,
    "## 17. Comparables de ventes DVF",
    "comparables DVF dans l’addendum",
  ],
  [addendum, "get_property_comparables", "lecture DVF dans l’addendum"],
  [addendum, "recompute_property_comparables", "recalcul DVF dans l’addendum"],
  [
    addendum,
    "## 18. Domaines sources pour agent polyvalent",
    "catalogue de domaines dans l’addendum",
  ],
  [
    addendum,
    "list_listing_source_domains",
    "outil de domaines dans l’addendum",
  ],
  [
    addendum,
    "## 19. Revue des résultats immobiliers externes",
    "revue des résultats externes dans l’addendum",
  ],
  [
    addendum,
    "propose_external_property_results",
    "soumission externe dans l’addendum",
  ],
  [
    addendum,
    "## 20. Export CSV des comparables DVF — API/docs 1.13.0",
    "export CSV DVF dans l’addendum",
  ],
  [addendum, "tabular-csv-v2", "version d’extracteur CSV dans l’addendum"],
  [
    addendum,
    "## 21. Redirections Cloudflare des appels DVF — API/docs 1.13.1",
    "flag de redirection DVF dans l’addendum",
  ],
  [addendum, "fetch_redirect_error", "flag Cloudflare dans l’addendum"],
  [
    addendum,
    "## 22. Diagnostic réseau et redirections manuelles DVF — API/docs 1.13.2",
    "diagnostic réseau DVF dans l’addendum",
  ],
  [addendum, "dvf_invalid_redirect", "refus des redirections dans l’addendum"],
  [
    addendum,
    "## 23. Collecte UI multi-annonces et onglet Photos",
    "collecte UI multi-annonces dans l’addendum",
  ],
  [addendum, "businessday_0800_fr", "contexte temporel dans l’addendum"],
  [addendum, "blacklist", "blacklist réseau dans l’addendum"],
  [addendum, "PRIM est le fournisseur unique", "mobilité PRIM dans l’addendum"],
  [addendum, "sans R2", "sauvegardes locales dans l’addendum"],
  [readme, "archive historique 0.7", "lien vers l’archive dans le README"],
  [
    readme,
    "contrat applicable est API/docs 1.13.2",
    "version courante dans le README",
  ],
  [deployment, "npm run update:deploy", "commande de mise à jour documentée"],
];

for (const [content, marker, label] of required) {
  if (!content.includes(marker))
    throw new Error(`Documentation incomplète : ${label} (${marker})`);
}

for (const [content, link, label] of [
  [initial, "./addendum-2026-12-28.md", "addendum"],
  [initial, "../deployment.md", "déploiement"],
  [readme, "docs/specifications/addendum-2026-12-28.md", "addendum"],
  [readme, "docs/deployment.md", "déploiement"],
]) {
  if (!content.includes(link))
    throw new Error(`Lien documentaire absent : ${label}`);
}

console.log(
  "Specifications alignées : archive 0.7, contrat 1.13.2 et liens de déploiement valides.",
);
