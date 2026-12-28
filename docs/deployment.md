# Bootstrap et déploiement depuis le poste utilisateur

L’addendum 2026-12-28, section 5, prévaut sur l’ancien déploiement GitHub Actions de la spécification initiale. La CI GitHub reste en lecture seule. Les ressources Cloudflare sont créées et administrées par des scripts exécutés sur votre poste, avec votre session Wrangler ; aucun token n’est demandé à Vibe.

## 1. Prérequis

- Node.js 22.12 ou supérieur et npm ;
- Git ;
- GitHub CLI `gh` authentifié avec accès à `pzia/Taniere` ;
- un compte Cloudflare autorisé à créer D1, Queues et Workers ;
- un navigateur pour le SSO Wrangler.

Aucun service R2 n’est requis. Les ressources Cloudflare peuvent être payantes. Le script affiche le compte sélectionné et demande de taper `oui` avant leur création/réutilisation, puis une seconde fois avant la production.

## 2. Bootstrap initial

Depuis le dossier parent dans lequel le projet doit être créé :

```bash
gh api repos/pzia/Taniere/contents/bootstrap.mjs \
  -H "Accept: application/vnd.github.raw+json" > bootstrap.mjs
node bootstrap.mjs
```

Le bootstrap :

1. clone `pzia/Taniere` dans `./Taniere` avec `gh`, ou avec Git si `gh` est absent ;
2. vérifie que la copie est sur `main`, que son origine est bien `pzia/Taniere` et que son arbre est propre ;
3. exécute `npm ci`, le format, le lint, le typage, la documentation, les migrations statiques, tous les tests, l’audit npm et le build ;
4. réutilise la session Wrangler ou ouvre `wrangler login` ;
5. sélectionne le compte Cloudflare, automatiquement s’il est unique, sinon par numéro ou avec `--account-id <id>` ;
6. crée ou réutilise les ressources après confirmation ;
7. génère `wrangler.local.jsonc` sans modifier `wrangler.jsonc` ;
8. exporte D1 localement, applique les migrations, déploie la préproduction, préserve seulement les coffres historiques existants et exécute un smoke public ;
9. après une confirmation explicite, recommence en production avec un nouvel export local.

Alternative sans télécharger le wrapper :

```bash
gh repo clone pzia/Taniere ./Taniere -- --depth 1
cd Taniere
npm run bootstrap
```

Le script est reprise-safe : les identifiants déjà mémorisés sont réutilisés et les ressources existantes sont recherchées par nom. Un dossier `./Taniere` déjà présent doit être une copie authentique de `pzia/Taniere`.

### Ressources gérées et sauvegardes

| Environnement | D1                   | File / DLQ                                                    | Worker               | Export local automatique          |
| ------------- | -------------------- | ------------------------------------------------------------- | -------------------- | --------------------------------- |
| Préproduction | `taniere-preprod`    | `taniere-preprod-travel` / `taniere-preprod-travel-dlq`       | `taniere-preprod`    | `.cloudflare/backups/preprod/`    |
| Production    | `taniere-production` | `taniere-production-travel` / `taniere-production-travel-dlq` | `taniere-production` | `.cloudflare/backups/production/` |

Avant chaque déploiement et l’application de ses migrations, `wrangler d1 export --remote` crée un fichier `<horodatage>-<commit>.sql` dans le dossier de l’environnement. Le fichier est écrit temporairement puis renommé après succès, en mode 600, dans un dossier en mode 700. Aucun bucket, envoi R2 ou stockage distant de sauvegarde n’est utilisé.

Les exports ne sont pas supprimés automatiquement : définissez vous-même leur rétention et conservez-les dans une sauvegarde privée, idéalement chiffrée. Les alertes et un éventuel domaine personnalisé restent à configurer dans Cloudflare.

### URL de recette

Le smoke utilise uniquement l’URL du Worker présent dans les targets `Deployed <nom-du-worker> triggers`. Les `Version Preview URL` Wrangler sont ignorées, et une ancienne URL de preview présente dans `.cloudflare/state.json` est rejetée au lieu d’être réutilisée. Un domaine personnalisé mémorisé reste prioritaire. Les erreurs HTTP du smoke affichent désormais l’URL exacte fautive pour faciliter le diagnostic.

## 3. Fichiers locaux à préserver

Tous ces chemins sont ignorés par Git :

| Chemin                                   | Contenu                                                           | Protection                            |
| ---------------------------------------- | ----------------------------------------------------------------- | ------------------------------------- |
| `.cloudflare/state.json`                 | Compte, identifiants D1, noms de ressources et URL                | mode 600                              |
| `.cloudflare/preprod-credentials-key`    | Clé AES du coffre historique, absente d’une nouvelle installation | mode 600, secrète                     |
| `.cloudflare/production-credentials-key` | Clé AES du coffre historique, absente d’une nouvelle installation | mode 600, secrète                     |
| `.cloudflare/backups/<env>/`             | Exports SQL D1 horodatés                                          | fichiers 600, dossiers 700, sensibles |
| `wrangler.local.jsonc`                   | Configuration générée avec le compte et les vrais IDs D1          | mode 600                              |
| `.env.deploy`                            | Facultatif : identifiants de smoke authentifié                    | mode 600, secret                      |

Conserver `.cloudflare/` dans une sauvegarde privée. Les exports SQL contiennent des données métier et des éléments d’authentification : ne les publiez et ne les commitez jamais. Les fichiers de coffre ne concernent que d’éventuelles données PRIM historiques ; ils ne sont ni créés ni requis pour une nouvelle installation.

## 4. Première connexion et secrets applicatifs

Le smoke initial est volontairement public : il vérifie la SPA et `/api/auth/status`, sans créer de compte. Ouvrir l’URL affichée à la fin du bootstrap :

1. créer le mot de passe unique avec confirmation, entre 12 et 200 caractères ;
2. ouvrir `Configuration > Mobilité` et vérifier le fournisseur BAN/MOTIS ainsi que les versions affichées ;
3. pour MCP, ouvrir `Configuration > Accès MCP` et copier immédiatement le secret affiché une seule fois dans le connecteur.

Le hash PBKDF2 du compte est dans D1 avec 100 000 iterations, afin de respecter le plafond natif de Cloudflare Workers. Les hash déclarant un coût supérieur sont refusés avec une erreur de configuration explicite. Aucune clé PRIM n’est demandée ni renvoyée. Tant que les versions affichées valent `unversioned` ou que MOTIS n’est pas configuré, les calculs de trajet restent explicitement indisponibles ; il faut renseigner les versions réelles et le service HTTPS authentifié avant toute recette fonctionnelle.

## 5. Mise à jour

Depuis `./Taniere`, sur `main`, sans changement local non commité :

```bash
npm run update:deploy
```

La commande refuse toute autre branche, toute origine différente et tout arbre sale. Elle exécute :

1. `git pull --ff-only`, relais vers les nouveaux scripts si le HEAD change, puis `npm ci` ;
2. tous les contrôles et le build ;
3. le SSO Wrangler existant, avec nouvelle connexion si la session a expiré ;
4. la capture de la version Worker, un export D1 dans `.cloudflare/backups/<env>/` et les migrations non destructives ;
5. le déploiement et le smoke de préproduction ;
6. après taper `oui`, un nouvel export local, les migrations, le déploiement et le smoke de production.

En cas d’échec du smoke seulement, le Worker revient à la version précédente lorsqu’elle est connue. Un échec avant le smoke ne provoque aucun rollback. Aucune migration D1 n’est annulée automatiquement ; une restauration D1 reste une opération manuelle à partir de l’export SQL local. Suivre [la procédure de restauration jetable et de rétention](./restore-d1.md) et consulter [la preuve datée](./restore-evidence.md) avant toute opération réelle.

La sélection de photo significative est additive et ne crée aucun stockage public. Son affichage utilise l’URL HTTPS explicitement fournie par l’utilisateur, avec `referrerPolicy="no-referrer"` et un repli en cas d’indisponibilité. Après déploiement, recetter sur navigateur réel la photo, son repli, le premier onglet Synthèse, les résumés clavier de la carte et l’absence de déplacement automatique de celle-ci.

### Retour arrière du catalogue d’actions

Pour revenir à un Worker sans catalogue, désactiver les actions dans `Configuration > Actions métiers`, conserver les propositions et l’audit, puis déployer la version précédente après un nouvel export D1. Les tables additives ne sont pas supprimées et l’historique reste consultable dans D1. Toute suppression physique exceptionnelle exige une procédure manuelle séparée, une sauvegarde préalable et une approbation humaine ; elle ne fait jamais partie du déploiement ou du rollback automatique.

### Smoke authentifié optionnel

Sans identifiants, la mise à jour exécute le smoke public SPA/auth. Pour ajouter session, CSRF, API, filtres et MCP, créer localement `.env.deploy` en mode 600 :

```bash
touch .env.deploy
chmod 600 .env.deploy
```

Puis y renseigner vous-même, sans les partager :

```dotenv
PREPROD_SMOKE_PASSWORD=<mot-de-passe-de-préproduction>
PREPROD_SMOKE_MCP_SECRET=<secret-MCP-de-préproduction>
PRODUCTION_SMOKE_PASSWORD=<mot-de-passe-de-production>
PRODUCTION_SMOKE_MCP_SECRET=<secret-MCP-de-production>
SMOKE_FILTERS_JSON={"candidates_only":true}
```

Pour chaque environnement, le mot de passe et le secret MCP doivent être présents ensemble. Le compte et le secret MCP doivent déjà avoir été créés dans l’UI correspondante. Les variables génériques `SMOKE_PASSWORD` et `SMOKE_MCP_SECRET` peuvent servir de repli commun, mais les valeurs spécifiques sont préférables. `SMOKE_FILTERS_JSON` est facultatif. Les valeurs ne sont ni affichées ni commitées.

### Benchmark de mobilité local

Avec un MOTIS de prototype écoutant uniquement sur `127.0.0.1:8080`, exécuter :

```bash
npm run benchmark:mobility
```

Le script mesure 40 couples sur quatre contextes, en séquentiel, et écrit un rapport mode 600 dans `.cloudflare/benchmarks/`. `BENCHMARK_OUTPUT` permet de choisir un autre emplacement local, `BENCHMARK_GEOPF=1` ajoute les appels publics piétons et `BENCHMARK_STRICT=1` exige une couverture d’au moins 95 %. Le rapport mesure seulement la couverture et la latence locales ; il ne valide pas le dimensionnement ni le retour arrière de l’infrastructure cible.

## 6. Coffre historique et récupération

PRIM est désactivé et aucune nouvelle donnée n’est ajoutée au coffre. Une installation existante conserve ses fichiers et son secret pour ne pas rendre son historique illisible ; une nouvelle installation ne les provisionne pas.

Si un fichier local historique est perdu, le restaurer depuis sa sauvegarde privée. Une rotation n’est envisagée qu’après acceptation explicite de la perte des anciennes données chiffrées :

```bash
node bootstrap.mjs --rotate-credentials-key
```

Cette option demande confirmation et remplace les clés locales et distantes concernées. Ne pas supprimer les fichiers de coffre pour contourner cette confirmation.

## 7. Administration GitHub et recette restante

Dans `Settings > Branches > Branch protection rules` pour `main`, exiger le check `verify` de la CI, une pull request et l’interdiction des force-push/suppressions. Il n’y a plus de GitHub App de fusion, de secrets Cloudflare GitHub ou de workflows de déploiement à administrer.

Avant usage réel, recetter encore :

- le déploiement MOTIS derrière HTTPS avec authentification et limitation de débit, les versions réelles GTFS/OSM/moteur, un import isolé et la preuve de retour arrière en préproduction ;
- MCP Inspector puis les connecteurs Vibe Work web et Android ;
- l’installation PWA et le partage sur les appareils cibles ;
- la navigation clavier, les cibles tactiles, les contrastes et l’absence de débordement de 320 à 1440 px sur navigateur réel ;
- les alertes 5xx et files en échec ;
- l’application de la politique manuelle de rétention et de suppression sécurisée des exports locaux, décrite dans [le guide de restauration](./restore-d1.md).
