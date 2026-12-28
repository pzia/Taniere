# Taniere

Application web mono-utilisateur, adaptive et installable pour rechercher des biens immobiliers à Paris, les comparer et suivre leurs temps de trajet. React/TypeScript/Vite/Leaflet côté client ; Worker Cloudflare, D1, Queues et Durable Object côté serveur ; serveur MCP Streamable HTTP pour Vibe.

La spécification initiale est dans [`docs/specifications/recherche-immobiliere-paris.md`](docs/specifications/recherche-immobiliere-paris.md). L’[addendum du 28 décembre 2026](docs/specifications/addendum-2026-12-28.md) consolide les chambres incertaines, les valeurs sourcées, le salon, les doublons et le suivi des liens ; il prévaut en cas de contradiction.

## Fonctionnalités

- Liste, carte OpenStreetMap et export issus du même résultat filtré, avec seuils stricts indépendants par destination.
- Biens conservés sans suppression définitive ; non-candidats masqués par défaut.
- `bedrooms` nullable avec statut `confirmed` / `approximate` / `disputed` / `unknown`, sans conversion de l’inconnu en zéro.
- Chambre de service et pièces convertibles distinctes ; `living_room_m2` dans le noyau pour les filtres d’intervalle.
- Prix, surface et configurations concurrentes conservés dans des observations datées et sourcées par URL.
- Cave (`storage.cellar`) et type de salle de bains (`bathroom.type`) en métadonnées typées.
- Suivi manuel `last_verified_at`, `link_status` et `availability` des annonces, sans scraping.
- Propositions de fusion de doublons non destructives avec revue utilisateur et contrôle atomique des versions.
- Localisation historique, rayon d’incertitude, scores déclaré/validé et propositions agent.
- Notes utilisateur et agent séparées, métadonnées typées, statuts et filtres sauvegardés dans D1.
- Session PBKDF2/CSRF, secrets MCP hashés avec rotation, guide agent versionné et outils MCP statiques.
- PWA avec service worker limité au socle statique ; `/api/*` et `/mcp` restent réseau uniquement.

## Démarrage local

Prérequis : Node.js 22.12+, npm et un compte Cloudflare pour les ressources distantes. PRIM est nécessaire uniquement pour le géocodage et les trajets réels.

```bash
npm ci
cp .dev.vars.example .dev.vars
npm run secret:password-hash   # saisie TTY masquée, écrit .dev.vars en permissions 600
npm run db:migrate:local
npm run dev                    # Worker/API sur http://127.0.0.1:8787
```

Dans un second terminal :

```bash
npm run dev:spa                # SPA sur http://127.0.0.1:5173, proxy /api et /mcp
```

Le mot de passe initial n’existe pas par défaut. `PRIM_API_KEY` reste vide tant que le géocodage n’est pas utilisé. `PRIM_WALK_VERIFIED=false` empêche de présenter un trajet multimodal comme un trajet piéton ; ne le passer à `true` qu’après validation des paramètres PRIM réels.

### Connecteur MCP local

```bash
npm run secret:mcp             # crée .mcp-secret.json en permissions 600
npm run secret:mcp:store       # stocke uniquement le hash dans la D1 locale
```

Ouvrez vous-même `.mcp-secret.json` pour copier le secret dans le connecteur Vibe ; ne le collez pas dans une conversation. L’URL locale est `http://127.0.0.1:8787/mcp`, avec `Authorization: Bearer <secret>`. L’outil `get_agent_documentation` documente les 17 outils et les sept chapitres du guide.

## Vérifications

```bash
npm run format:check
npm run lint
npm run typecheck
npm run docs:check
npm run db:check-migrations
npm test                       # validation, D1, MCP, auth, trajets, locations, fusions
npm audit --audit-level=high
npm run db:migrate:local
npm run build                  # SPA + typecheck + wrangler deploy --dry-run
```

Les tests d’intégration utilisent un vrai D1 Miniflare jetable. Les appels PRIM sont simulés ou laissés explicitement indisponibles ; ils ne remplacent pas la recette PRIM/Vibe/Android sur un environnement HTTPS.

## Déploiement

La procédure administrative et les secrets/variables GitHub requis sont détaillés dans [`docs/deployment.md`](docs/deployment.md). La sandbox ne reçoit aucun secret de production.

- `ci.yml` vérifie chaque PR sans secrets Cloudflare.
- `merge.yml` fusionne seulement une PR non draft, au SHA exact testé, à l’état GitHub `clean`, sans chemin privilégié, migration destructive ou secret détecté.
- `deploy.yml` sauvegarde D1 vers R2 privé, migre et déploie la préproduction, exécute les smoke tests, puis recommence en production. Seul un échec du smoke test déclenche le rollback Worker ; une migration n’est jamais annulée automatiquement.
- `backup.yml` exporte quotidiennement la production vers le bucket privé. La rétention de 30 jours et les tests de restauration sont administrés dans Cloudflare.
- `admin-secret.yml` injecte manuellement `AUTH_PASSWORD_HASH` ou `PRIM_API_KEY`.

Cette implémentation initiale modifie l’authentification, l’infrastructure et les workflows : elle porte donc `manual-required` et ne doit pas être fusionnée automatiquement.

## Limites à recetter avant production

- Paramètres PRIM de marche exclusive et quotas du compte réel.
- Connecteur MCP personnalisé dans Vibe Work web et application Android cible, avec MCP Inspector.
- Installation PWA Chrome Android, raccourci Firefox Android et Web Share API/replis sur appareils réels.
- Ressources Cloudflare, protections GitHub, app de fusion, alertes, rétention R2 et restauration trimestrielle.
