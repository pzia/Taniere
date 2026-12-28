# Administration et déploiement

Aucun secret de production ne doit être placé dans la sandbox, le dépôt, une conversation, une Skill ou une Knowledge. Les valeurs entre crochets ci-dessous sont des actions administrateur, pas des commandes à exécuter avec des secrets réels dans cette session.

## 1. Ressources Cloudflare

Créer séparément, avec un compte administrateur :

- D1 `taniere`, `taniere-preprod`, `taniere-production` ;
- files `taniere-travel`, `taniere-preprod-travel`, `taniere-production-travel` et leurs DLQ ;
- Workers initiaux `taniere`, `taniere-preprod`, `taniere-production` afin de permettre les déploiements Editor et la capture de version ;
- buckets R2 privés `PREPROD_BACKUP_BUCKET` et `PRODUCTION_BACKUP_BUCKET`, avec rétention de 30 jours et aucun accès public ;
- alertes 5xx, 429 PRIM, files en échec, échecs MCP et déploiements interrompus.

Remplacer les trois `database_id` placeholder dans `wrangler.jsonc`. Ce changement est privilégié et porte `manual-required`. Ne pas rendre un bucket, une route D1, un Worker ou un tunnel public dans la sandbox.

## 2. Protections GitHub

Dans `Settings > Branches > Branch protection rules` pour `main` :

- exiger le check `verify` du workflow CI ;
- exiger une pull request et interdire les force-push/suppressions ;
- ne pas exiger de revue humaine pour les changements standards si l’automatisation choisie est conservée ;
- conserver la revue humaine pour `manual-required` et les chemins privilégiés.

Installer une GitHub App de fusion distincte, limitée à ce dépôt, avec `contents: write` et `pull-requests: write`. Stocker son ID et sa clé privée dans `MERGE_APP_ID` et `MERGE_APP_PRIVATE_KEY`. Tester la chaîne sur une PR jetable avant de l’activer pour de vrais changements.

## 3. Environnements GitHub Actions

Créer `preprod` et `production` avec approbateurs administrateur initiaux, puis les secrets propres à chaque environnement :

| Nom                     | Usage                                                               |
| ----------------------- | ------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | Token Editor limité aux Workers existants, D1/R2/Queues nécessaires |
| `CLOUDFLARE_ACCOUNT_ID` | Compte cible                                                        |
| `SMOKE_PASSWORD`        | Mot de passe jetable de l’environnement pour les smoke tests        |
| `SMOKE_MCP_SECRET`      | Secret MCP jetable de recette                                       |
| `ADMIN_SECRET_VALUE`    | Valeur injectée uniquement par le workflow manuel                   |

Variables d’environnement GitHub :

| Nom                                                 | Usage                                                |
| --------------------------------------------------- | ---------------------------------------------------- |
| `PREPROD_BASE_URL`, `PRODUCTION_BASE_URL`           | Origins HTTPS de recette                             |
| `PREPROD_BACKUP_BUCKET`, `PRODUCTION_BACKUP_BUCKET` | Buckets R2 privés                                    |
| `SMOKE_FILTERS_JSON`                                | Filtre JSON optionnel avec seuils multi-destinations |

Secrets au niveau du dépôt : `MERGE_APP_ID`, `MERGE_APP_PRIVATE_KEY`.

## 4. Secrets Worker et MCP

Générer le hash PBKDF2 hors ligne avec `npm run secret:password-hash`, puis placer sa valeur dans `ADMIN_SECRET_VALUE` et exécuter manuellement `Manual secret administration` pour `AUTH_PASSWORD_HASH`. Recommencer avec la clé PRIM pour `PRIM_API_KEY`. Ne jamais afficher ces valeurs dans les logs.

Après le premier déploiement, se connecter à la SPA et utiliser `Configuration > Accès MCP` pour créer le secret de recette. Deux secrets actifs maximum pendant la rotation. Le workflow de smoke test échouera tant que le hash du secret jetable n’est pas présent dans la D1 cible ; l’administrateur peut utiliser `npm run secret:mcp:store -- --remote --env <env> --database <base>` depuis un poste administrateur autorisé.

## 5. Recette obligatoire avant production automatique

1. Valider par des appels PRIM réels les paramètres `journeys` en transports et en marche exclusive, ainsi que les quotas du compte. Ne mettre `PRIM_WALK_VERIFIED=true` qu’après preuve.
2. Déployer un serveur MCP HTTPS de test et vérifier `initialize`, `tools/list` et les schémas avec MCP Inspector.
3. Recetter le connecteur Bearer dans Vibe Work web **et sur l’application Android cible** : guide, lecture, création refusée/acceptée, notes, métadonnées, localisation et révocation.
4. Vérifier Chrome Android pour l’installation PWA, Firefox Android pour le raccourci, et Web Share API avec replis copie/téléchargement.
5. Tester la fusion automatique sur une PR jetable, le blocage d’un SHA différent, d’un chemin privilégié et d’une migration destructive.
6. Exécuter une restauration d’essai depuis un export R2 dans une base jetable, puis documenter le résultat. Les migrations appliquées ne sont jamais annulées automatiquement.

## 6. Déploiement et retour arrière

Après fusion sur `main`, le workflow déploie dans l’ordre : vérifications du SHA, capture de la version Worker courante, export D1 vers R2 privé, contrôle des migrations, migration, déploiement préproduction, smoke tests, puis même chaîne en production.

Seul l’échec du step `smoke` déclenche `wrangler rollback <version-précédente>`. Un échec avant le déploiement ne provoque aucun rollback. Une migration D1 déjà appliquée n’est jamais annulée automatiquement ; sa restauration exige une procédure manuelle depuis la sauvegarde.
