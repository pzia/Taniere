# Taniere

Application web mono-utilisateur, adaptive et installable pour rechercher des biens immobiliers à Paris, les comparer et suivre leurs temps de trajet. React/TypeScript/Vite/Leaflet côté client ; Worker Cloudflare, D1, Queues et Durable Object côté serveur ; serveur MCP Streamable HTTP pour Vibe.

La [spécification initiale](docs/specifications/recherche-immobiliere-paris.md) est conservée comme archive historique 0.7. Le contrat applicable est API/docs 1.3.0 : l’[addendum du 28 décembre 2026](docs/specifications/addendum-2026-12-28.md) consolide les chambres incertaines, les valeurs sourcées, le salon, les doublons, le compte initial, la mobilité BAN/MOTIS et le déploiement local ; il prévaut en cas de contradiction. La [procédure de déploiement](docs/deployment.md) décrit les commandes à exécuter depuis le poste utilisateur.

## Fonctionnalités

- Liste, carte OpenStreetMap et export issus du même résultat filtré, avec seuils stricts indépendants par destination.
- Biens conservés sans suppression définitive ; non-candidats masqués par défaut.
- `bedrooms` nullable avec statut `confirmed` / `approximate` / `disputed` / `unknown`, sans conversion de l’inconnu en zéro.
- Chambre de service et pièces convertibles distinctes ; `living_room_m2` dans le noyau pour les filtres d’intervalle.
- Prix, surface et configurations concurrentes conservés dans des observations datées et sourcées par URL.
- Cave (`storage.cellar`) et type de salle de bains (`bathroom.type`) en métadonnées typées.
- Suivi manuel `last_verified_at`, `link_status` et `availability` des annonces, sans scraping.
- Propositions de fusion de doublons non destructives avec revue utilisateur et contrôle atomique des versions.
- Localisation historique, rayon d’incertitude, scores déclaré/validé et propositions agent sans remplacement avant revue.
- Enrichissement d’adresse idempotent avec preuves UUID, photos HTTPS ajoutées par l’utilisateur et revue individuelle accepter/corriger/refuser.
- Notes utilisateur et agent séparées, métadonnées typées, statuts et filtres sauvegardés dans D1.
- Catalogue d’actions déclaratives personnalisé dans D1, propositions MCP idempotentes et revue utilisateur avant toute exécution allowlistée.
- Création atomique du compte à la première connexion, sessions PBKDF2/CSRF et secrets MCP hashés avec rotation.
- PRIM désactivé : géocodage BAN, marche Géoplateforme et multimodal MOTIS auto-hébergé, avec estimations théoriques, versions de données et cache partitionné par fournisseur.
- PWA avec service worker limité au socle statique ; `/api/*` et `/mcp` restent réseau uniquement.

## Démarrage local

Prérequis : Node.js 22.12+, npm et Git. BAN/Géoplateforme ne demande aucune clé. MOTIS reste à configurer séparément pour les trajets multimodaux.

```bash
npm ci
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run build
npm run dev
```

Ouvrir `http://127.0.0.1:8787` et créer le mot de passe unique à la première connexion. Aucune clé PRIM n’est demandée. `Configuration > Mobilité` affiche le fournisseur et les versions. Tant que `unversioned` ou l’absence de MOTIS est signalé, les calculs sont explicitement indisponibles ; il ne faut pas les présenter comme des estimations validées.

La marche utilise uniquement Géoplateforme et le multimodal uniquement MOTIS, sans addition de durées. Pour le développement SPA à chaud, `npm run dev:spa` sert aussi `http://127.0.0.1:5173` avec proxy `/api` et `/mcp`.

### Connecteur MCP local

```bash
npm run secret:mcp
npm run secret:mcp:store
```

Ouvrir vous-même `.mcp-secret.json` pour copier le secret dans le connecteur Vibe ; ne le collez pas dans une conversation. L’URL locale est `http://127.0.0.1:8787/mcp`, avec `Authorization: Bearer <secret>`. L’outil `get_agent_documentation` documente les 21 outils et les sept chapitres du guide.

## Vérifications

```bash
npm run format:check
npm run lint
npm run typecheck
npm run docs:check
npm run db:check-migrations
npm test
npm audit --audit-level=high
npm run db:migrate:local
npm run build
```

Les tests utilisent un vrai D1 Miniflare jetable et des réponses BAN/MOTIS simulées. Ils couvrent aussi la syntaxe et l’aide des scripts sans appel Cloudflare. La CI ne dépend d’aucun service externe ; elle ne remplace pas la recette MOTIS/Vibe/Android sur l’infrastructure HTTPS cible.

## Bootstrap Cloudflare depuis votre poste

Prérequis : Node.js 22.12+, Git, GitHub CLI authentifié sur `pzia/Taniere`, un compte Cloudflare et un navigateur pour le SSO Wrangler. Depuis le dossier parent dans lequel créer `./Taniere` :

```bash
gh api repos/pzia/Taniere/contents/bootstrap.mjs \
  -H "Accept: application/vnd.github.raw+json" > bootstrap.mjs
node bootstrap.mjs
```

Le script clone le dépôt, exécute `npm ci` et tous les contrôles, ouvre le SSO si nécessaire, puis demande confirmation avant les ressources potentiellement payantes et avant la production. Il crée ou réutilise les D1, files, DLQ et Workers de préproduction et production, sans aucun service R2. Les sauvegardes D1 sont des exports SQL locaux automatiques dans `.cloudflare/backups/`. Aucun token Cloudflare n’est à copier dans une conversation ou dans le dépôt.

Alternative après clonage manuel :

```bash
gh repo clone pzia/Taniere ./Taniere -- --depth 1
cd Taniere
npm run bootstrap
```

À la fin, ouvrir l’URL de production affichée et créer le compte unique. Aucune clé PRIM n’est nécessaire. Le bootstrap ne crée aucun compte, aucun secret MCP automatique et aucun service MOTIS. Les identifiants non secrets sont dans `.cloudflare/state.json` ; les clés locales du coffre dans `.cloudflare/` doivent être conservées dans une sauvegarde privée.

## Mise à jour et déploiement

Depuis la copie locale, sur `main` et avec un arbre Git propre :

```bash
cd Taniere
npm run update:deploy
```

La commande effectue `git pull --ff-only`, relais vers les nouveaux scripts si nécessaire, `npm ci`, tous les contrôles, un export D1 local dans `.cloudflare/backups/`, les migrations non destructives, le déploiement et le smoke test de préproduction, puis demande confirmation pour recommencer en production. Seul un échec du smoke déclenche un rollback Worker ; une migration D1 n’est jamais annulée automatiquement.

La procédure complète, les fichiers locaux et le smoke authentifié optionnel sont dans [`docs/deployment.md`](docs/deployment.md). GitHub Actions exécute uniquement la CI ; aucun workflow de fusion ou de déploiement Cloudflare n’est conservé. Les preuves et limites du prototype BAN/MOTIS sont consignées dans [l’addendum, section 9](docs/specifications/addendum-2026-12-28.md#9-mobilitébanggéoplateformemotis--apidocs-130).

## Limites à recetter avant production

- Configuration MOTIS HTTPS authentifiée, versions réelles, import isolé et preuve de retour arrière en préproduction ; tant que ces étapes ne sont pas faites, les calculs restent explicitement indisponibles.
- Connecteur MCP personnalisé dans Vibe Work web et application Android cible, avec MCP Inspector.
- Installation PWA Chrome Android, raccourci Firefox Android et Web Share API/replis sur appareils réels.
- Alertes Cloudflare, application de la rétention des exports locaux et protections de la branche `main`. La restauration D1 jetable est documentée dans [`docs/restore-d1.md`](docs/restore-d1.md), avec sa [preuve datée](docs/restore-evidence.md).
