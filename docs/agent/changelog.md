# Journal des changements du guide

## docs 1.1.0 — API 1.1.0 — 2026-12-28

- Statuts `confirmed`, `approximate`, `disputed` et `unknown` pour les chambres, sans conversion de l’inconnu en zéro.
- Compteurs distincts pour chambres de service et pièces convertibles ; `living_room_m2` promu dans le noyau.
- Observations de prix, surface et configuration sourcées par URL et par date.
- Suivi manuel `last_verified_at`, `link_status` et `availability` des annonces.
- Propositions de fusion de doublons non destructives avec revue utilisateur.

## docs 1.0.0 — API 1.0.0 — 2026-12-28

- Première version du contrat MCP Streamable HTTP authentifié par Bearer.
- Outils statiques de lecture et d’écriture, documentation par `get_agent_documentation`.
- Noyau strict avec `bedrooms` obligatoire non nullable et créations idempotentes.
- Notes utilisateur et agent séparées, versions optimistes et historique des localisations.
- Filtres stricts à seuil individuel par destination et temps partiels explicitement indiqués.

Toute modification incompatible impose une nouvelle version API et une entrée dans ce journal.
