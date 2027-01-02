# Taniere

Application web mono-utilisateur, adaptive et installable pour rechercher des biens immobiliers à Paris, les comparer et suivre leurs temps de trajet. React/TypeScript/Vite/Leaflet côté client ; Worker Cloudflare, D1, Queues et Durable Object côté serveur ; serveur MCP Streamable HTTP pour Vibe.

La [spécification initiale](docs/specifications/recherche-immobiliere-paris.md) est conservée comme archive historique 0.7. Le contrat applicable est API/docs 1.13.2 : l’[addendum du 28 décembre 2026](docs/specifications/addendum-2026-12-28.md) consolide les chambres incertaines, les valeurs sourcées, le salon, les doublons, le compte initial, la mobilité PRIM Navitia et le déploiement local ; il prévaut en cas de contradiction. La [procédure de déploiement](docs/deployment.md) décrit les commandes à exécuter depuis le poste utilisateur.

## Fonctionnalités

- Liste, carte OpenStreetMap et export issus du même résultat filtré, avec seuils stricts indépendants par destination.
- Biens conservés sans suppression définitive ; non-candidats masqués par défaut.
- `bedrooms` nullable avec statut `confirmed` / `approximate` / `disputed` / `unknown`, sans conversion de l’inconnu en zéro.
- Chambre de service et pièces convertibles distinctes ; `living_room_m2` dans le noyau pour les filtres d’intervalle.
- Prix, surface et configurations concurrentes conservés dans des observations datées et sourcées par URL.
- Cave (`storage.cellar`) et type de salle de bains (`bathroom.type`) en métadonnées typées.
- Suivi manuel `last_verified_at`, `link_status` et `availability` des annonces, sans scraping.
- Catalogue MCP `list_listing_source_domains` pour agent polyvalent externe, enrichi des domaines présents dans les URL Taniere, sans collecte réseau ni URL de fiche exposée.
- Propositions de fusion de doublons non destructives avec revue utilisateur et contrôle atomique des versions.
- Localisation historique, rayon d’incertitude, scores déclaré/validé et propositions agent sans remplacement avant revue.
- Enrichissement d’adresse idempotent avec preuves UUID, photos HTTPS et revue individuelle accepter/corriger/refuser.
- Ajout de photo et choix de `cover_photo` via MCP après approbation, avec auteur tracée, idempotence et version optimiste, sans validation distante de l’image.
- Détection à la demande des photos candidates dans le HTML des annonces via l’onglet UI dédié « Photos » — toutes les annonces associées, erreurs partielles, déduplication et « Tout sélectionner » — et via le MCP, avec blacklist réseau, confirmation utilisateur et traçabilité, sans modification automatique du bien.
- Notes utilisateur et agent séparées, métadonnées typées, statuts et filtres sauvegardés dans D1.
- Catalogue d’actions déclaratives personnalisé dans D1, propositions MCP idempotentes et revue utilisateur avant toute exécution allowlistée.
- Création, modification et activation de définitions d’actions via propositions MCP relues dans l’UI, avec conflits de version, audit avant/après et exécuteur allowlisté non modifiable par l’agent.
- Recalcul des temps de trajet via `recompute_travel_times` dans le MCP, après approbation explicite et sans dupliquer les tâches actives ni les estimations valides.
- Comparables de ventes DVF géolocalisées dans l’onglet « Comparables » et via `get_property_comparables` / `recompute_property_comparables`, avec exports CSV officiels bornés, score explicable sur 100, prix facultatif désactivé par défaut, déduplication multi-lots, caches brut/résultat, historique et sources Licence Ouverte 2.0.
- Création atomique du compte à la première connexion, sessions PBKDF2/CSRF et secrets MCP hashés avec rotation.
- PRIM est le fournisseur unique : géocodage et trajets via `/marketplace/v2/navitia`, en horaires `base_schedule`, avec token chiffré et cache partitionné. Les trajets visent le prochain jour ouvré français à 08:00, hors jours fériés, et ne sont recalculés que sur demande explicite. BAN/MOTIS est conservé uniquement comme adaptateur historique inactif.
- PWA avec service worker limité au socle statique ; `/api/*` et `/mcp` restent réseau uniquement.
- Partage natif et copie ciblés avec description, localisation, permalien `/?bien=<numeric_id>` et annonces ; export standard `biens.txt` conservé séparément.

## Démarrage local

Prérequis : Node.js 22.12+, npm et Git, ainsi qu’un token PRIM pour le géocodage et les trajets. Le coffre local chiffre ce token dans D1.

```bash
npm ci
cp .dev.vars.example .dev.vars
npm run secret:credentials-kek
npm run db:migrate:local
npm run build
npm run dev
```

Ouvrir `http://127.0.0.1:8787`, créer le mot de passe unique à la première connexion, puis saisir le token dans `Configuration > Clé PRIM`. Il est chiffré et jamais renvoyé par l’API.

Le géocodage et les trajets utilisent PRIM Navitia en `base_schedule`. Le multimodal reprend les paramètres validés du prototype. La marche seule reste désactivée tant que `PRIM_WALK_VERIFIED` n’est pas explicitement validé. Pour le développement SPA à chaud, `npm run dev:spa` sert aussi `http://127.0.0.1:5173` avec proxy `/api` et `/mcp`.

### Connecteur MCP local

```bash
npm run secret:mcp
npm run secret:mcp:store
```

Ouvrir vous-même `.mcp-secret.json` pour copier le secret dans le connecteur Vibe ; ne le collez pas dans une conversation. L’URL locale est `http://127.0.0.1:8787/mcp`, avec `Authorization: Bearer <secret>`. L’outil `get_agent_documentation` documente les 33 outils et les sept chapitres du guide.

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

Les tests utilisent un vrai D1 Miniflare jetable et des réponses PRIM/DVF simulées ; les adaptateurs historiques BAN/MOTIS sont testés séparément. Ils couvrent aussi la syntaxe et l’aide des scripts sans appel Cloudflare. La CI ne dépend d’aucun service externe ; elle ne remplace pas la recette PRIM/Vibe/Android sur l’infrastructure HTTPS cible.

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

À la fin, ouvrir l’URL de production affichée, créer le compte unique et ajouter le token dans `Configuration > Clé PRIM`. Le bootstrap ne crée aucun compte ni secret MCP automatique. Les identifiants non secrets sont dans `.cloudflare/state.json` ; les clés locales du coffre dans `.cloudflare/` doivent être conservées dans une sauvegarde privée.

## Mise à jour et déploiement

Depuis la copie locale, sur `main` et avec un arbre Git propre :

```bash
cd Taniere
npm run update:deploy
```

La commande effectue `git pull --ff-only`, relais vers les nouveaux scripts si nécessaire, `npm ci`, tous les contrôles, un export D1 local dans `.cloudflare/backups/`, les migrations non destructives, le déploiement et le smoke test de préproduction, puis demande confirmation pour recommencer en production. Seul un échec du smoke déclenche un rollback Worker ; une migration D1 n’est jamais annulée automatiquement.

La procédure complète, les fichiers locaux et le smoke authentifié optionnel sont dans [`docs/deployment.md`](docs/deployment.md). GitHub Actions exécute uniquement la CI ; aucun workflow de fusion ou de déploiement Cloudflare n’est conservé. La réactivation de PRIM et les paramètres Navitia applicables sont consignés dans [l’addendum, section 10](docs/specifications/addendum-2026-12-28.md#10-réactivation-de-prim--apidocs-140).

## Limites à recetter avant production

- Recette PRIM réelle en préproduction avec le token utilisateur : géocodage, multimodal Navitia et quotas ; valider séparément la marche seule avant de passer `PRIM_WALK_VERIFIED` à `true`.
- Connecteur MCP personnalisé validé dans Vibe Work web et sur Android dans #7.
- Installation PWA Chrome Android et recette du nouveau partage ciblé sur appareils réels. Le raccourci Firefox, le partage natif, l’annulation, la copie, le téléchargement, le hors ligne et la déconnexion ont été validés dans #6 ; la simulation sans Web Share API est écartée par décision utilisateur.
- Recette DVF réelle en préproduction sur un bien disposant d’une localisation : livraisons disponibles, taille des extraits, quotas TabularAPI, pertinence des comparables et attribution Licence Ouverte 2.0. Les appels restent manuels et les tests CI simulés.
- Alertes Cloudflare, application de la rétention des exports locaux et protections de la branche `main`. La restauration D1 jetable est documentée dans [`docs/restore-d1.md`](docs/restore-d1.md), avec sa [preuve datée](docs/restore-evidence.md).
