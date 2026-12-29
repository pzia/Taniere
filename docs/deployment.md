# Bootstrap et déploiement depuis le poste utilisateur

L’addendum 2026-12-28, sections 5 et 10, prévaut sur l’ancien déploiement GitHub Actions de la spécification initiale. La CI GitHub reste en lecture seule. Les ressources Cloudflare sont créées et administrées par des scripts exécutés sur votre poste, avec votre session Wrangler ; aucun token n’est demandé à Vibe.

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
8. exporte D1 localement, applique les migrations, déploie la préproduction, configure le coffre PRIM et exécute un smoke public ;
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

| Chemin                                   | Contenu                                                  | Protection                            |
| ---------------------------------------- | -------------------------------------------------------- | ------------------------------------- |
| `.cloudflare/state.json`                 | Compte, identifiants D1, noms de ressources et URL       | mode 600                              |
| `.cloudflare/preprod-credentials-key`    | Clé AES du coffre PRIM                                   | mode 600, secrète                     |
| `.cloudflare/production-credentials-key` | Clé AES du coffre PRIM                                   | mode 600, secrète                     |
| `.cloudflare/backups/<env>/`             | Exports SQL D1 horodatés                                 | fichiers 600, dossiers 700, sensibles |
| `wrangler.local.jsonc`                   | Configuration générée avec le compte et les vrais IDs D1 | mode 600                              |
| `.env.deploy`                            | Facultatif : identifiants de smoke authentifié           | mode 600, secret                      |

Conserver `.cloudflare/` dans une sauvegarde privée. Les exports SQL contiennent des données métier et des éléments d’authentification : ne les publiez et ne les commitez jamais. Les identifiants d’état ne suffisent pas à déchiffrer le token PRIM si les fichiers de coffre sont perdus.

## 4. Première connexion et secrets applicatifs

Le smoke initial est volontairement public : il vérifie la SPA et `/api/auth/status`, sans créer de compte. Ouvrir l’URL affichée à la fin du bootstrap :

1. créer le mot de passe unique avec confirmation, entre 12 et 200 caractères ;
2. ouvrir `Configuration > Clé PRIM` et enregistrer le token PRIM, qui est chiffré puis jamais renvoyé ;
3. pour MCP, ouvrir `Configuration > Accès MCP` et copier immédiatement le secret affiché une seule fois dans le connecteur.

Le hash PBKDF2 du compte est dans D1 avec 100 000 iterations, afin de respecter le plafond natif de Cloudflare Workers. Les hash déclarant un coût supérieur sont refusés avec une erreur de configuration explicite. Les appels PRIM utilisent `/marketplace/v2/navitia` et l’en-tête `apikey`. Recetter le géocodage et le multimodal avec le vrai token ; la marche seule reste désactivée tant que `PRIM_WALK_VERIFIED` n’est pas passé à `true` après validation spécifique.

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

### Contexte temporel des trajets

La version API/docs 1.9.0 applique le contexte `businessday_0800_fr` : prochain jour ouvré français à 08:00 en `Europe/Paris`, hors jours fériés, avec calendrier `fr-paris-gregorian-v1` et règle `next-businessday-0800-v1`. La migration additive 0010 conserve la date demandée dans chaque tâche. Seule une action explicite de recalcul crée les tâches ; ouvrir un bien ou modifier une localisation/destination ne consomme plus le quota.

`PRIM_ENGINE_VERSION`, `PRIM_GTFS_VERSION` et `PRIM_OSM_VERSION` peuvent être renseignés dans `wrangler.jsonc` lorsque le fournisseur communique ces versions. Leur valeur vide signifie « non communiqué » et participe à la validation exacte du cache ; ne pas inventer de version. Après déploiement, recetter le recalcul avant et après 08:00, un week-end avec lundi férié et un changement d’heure, puis vérifier dans le diagnostic replié la date, le fuseau, le calendrier et les versions. Vérifier aussi qu’une simple ouverture de fiche ne crée aucune tâche dans `Configuration > Trajets`.

### Comparables DVF

La version API/docs 1.10.0 applique la migration additive 0011 et ajoute l’onglet « Comparables », les routes authentifiées et les deux outils MCP DVF. `DVF_TIMEOUT_MS` vaut `10000` et `DVF_EXTRACT_TTL_SECONDS` vaut `604800` par défaut dans chaque environnement Wrangler. Les seuls appels sortants autorisés sont le catalogue data.gouv.fr, découvert dynamiquement à chaque calcul, et les exports TabularAPI en HTTPS, sans R2 ni micro-API tierce.

Après déploiement, ouvrir un bien de test avec localisation courante, charger cinq comparables puis reload pour vérifier `cache_hit`. Tester « Recalculer » sans nouvelle requête d’extrait, « Actualiser l’extrait DVF », le rejeu MCP idempotent et le conflit de version. Recetter une adresse réelle non sensible ou une parcelle publique, la pertinence des distances et surfaces, les avertissements de source partielle et l’attribution DGFiP/data.gouv.fr Licence Ouverte 2.0. Surveiller les quotas TabularAPI ; aucun appel DVF ne doit avoir lieu à la simple ouverture d’une fiche ou pendant la CI.

La version API/docs 1.13.0 remplace l’export JSON TabularAPI par `/data/csv/`, avec parsing strict et extracteur `tabular-csv-v2`. Cette évolution sans migration invalide les anciens caches JSON au premier calcul ; la limite de 8 Mo, les filtres et le scoring restent inchangés. Après `npm run update:deploy`, refaire le calcul avec le profil par défaut puis « Actualiser l’extrait DVF » et vérifier les 21 colonnes, les surfaces, les codes postaux et les multi-lots. Si « La source DVF est injoignable » persiste, relever uniquement le `hostname` et l’`error_name` structurés pour distinguer une rejection réseau d’un statut HTTP ou d’un timeout ; ne pas partager l’URL filtrée ni de données personnelles. Le correctif de taille démontré ne dispense pas de cette recette réseau réelle.

La version API/docs 1.13.1 ajoute le flag Wrangler `fetch_redirect_error`, requis par `redirect: "error"` avec la date de compatibilité `2026-08-06`. Sans ce flag, Cloudflare lève un `TypeError` avant l’envoi de la requête au catalogue data.gouv.fr ; le runtime local `workerd 2026-12-17` a reproduit puis validé sa disparition avec le flag. Cette modification Wrangler porte `manual-required` et ne change ni les URL, ni le CSV, ni les caches. Après `npm run update:deploy`, vérifier que le guide MCP annonce bien **1.13.1**, puis recetter le chargement et l’actualisation des comparables depuis le Worker déployé.

La version API/docs 1.13.2 remplace `redirect: "error"` par `redirect: "manual"` et retire le flag devenu inutile. Les redirections sont refusées avec `dvf_invalid_redirect`, le statut et seulement le hostname de destination. Les exceptions ajoutent `error_message` avec query strings supprimées et limite de 500 caractères. Après `npm run update:deploy`, vérifier le guide **1.13.2** puis recetter les comparables. Si l’erreur persiste, transmettre uniquement `hostname`, `error_name`, `error_message` ou les détails `dvf_invalid_redirect`, sans HAR brut, cookie, URL complète ni donnée de fiche.

### Domaines sources pour agent externe

La version API/docs 1.11.0 ajoute l’outil MCP en lecture seule `list_listing_source_domains`, sans migration ni appel sortant. Il fusionne les domaines paramétrés avec ceux des URL enregistrées dans Taniere. Les inconnus sont marqués `discovered` et ne sont pas présentés comme vérifiés ; `include_candidates=true` ajoute les agences candidates. Aucun scraper, adaptateur de sitemap ou exécuteur multi-sites n’est déployé.

Après déploiement, appeler `tools/list` avec le secret MCP utilisateur puis `tools/call` sur `list_listing_source_domains` avec `{}` et avec `{"include_candidates":true}`. Vérifier que les domaines d’une fiche de test apparaissent, qu’un domaine inconnu est marqué `origin="taniere"`, que `share.google` reste exclu et qu’aucune URL de fiche n’apparaît dans la réponse. L’agent polyvalent utilisera ensuite ses propres outils de recherche ; sa recette et le respect des conditions des sites restent externes à Taniere.

### Revue des résultats immobiliers externes

La version API/docs 1.12.0 applique la migration additive 0012 et ajoute le 33e outil MCP `propose_external_property_results`. Elle enregistre l’action globale `global.review_external_property_results` dans le catalogue existant, sans collecteur réseau, nouvelle table, R2 ou fusion automatique. Cette migration et ce nouvel exécuteur portent l’étiquette `manual-required` et demandent une revue humaine avant fusion et déploiement. Pour rester compatible avec les anciennes contraintes D1, la migration conserve `executor_key=NULL` ; la clé métier résout l’exécuteur allowlisté et `executor_status="available"` dans les réponses.

Après `npm run update:deploy`, vérifier dans `tools/list` la présence des 33 outils, puis dans `list_business_actions` la version 1 de l’action, sa cible `global` et son exécuteur `available`. Soumettre une fixture non personnelle avec un bien de référence existant, une source active, un score justifié et une clé d’idempotence. Le rejeu avec le même corps doit retourner la même proposition ; un corps différent avec la même clé doit être refusé. Vérifier qu’une source candidate, inconnue ou exclue, qu’un quota dépassé et qu’une égalité de seuil sont refusés sans écriture.

Dans `Configuration > Actions métiers`, relire le score, les valeurs brutes, les erreurs source et les doublons. Tester la modification JSON puis l’acceptation : le nombre de biens et d’observations ne doit pas changer. Cliquer ensuite séparément sur `Importer après validation` : une création doit ajouter le bien, son URL et une observation datée/sourcée ; un rattachement doit conserver le noyau et ajouter seulement l’URL et l’observation à la version validée. Rejouer la soumission ne doit pas dupliquer l’observation. Un doublon potentiel, une version obsolète ou des prix/surface nuls pour une création doivent échouer sans faux succès. Désactiver l’action dans le catalogue doit suffire à suspendre ce parcours sans supprimer les propositions ni l’audit.

### Prévisualisation mobile de la carte

Sur les écrans de 720 px ou moins, la popup de marqueur est limitée à 45 % de la hauteur dynamique de l’écran. Elle conserve uniquement l’adresse sur deux lignes, le statut, le prix, la surface et l’action visible « Voir la fiche ». Le résumé enrichi reste affiché sur grand écran et dans la fiche existante, sans notes utilisateur, notes agent ou commentaires dans la prévisualisation.

« Voir la fiche » ouvre la même `PropertyEditor` que la liste, sur son onglet Synthèse, dans une feuille mobile de 96 % de la hauteur. « Retour à la carte », la croix ou Échap ferment sans changer les filtres, la sélection, le centre ou le zoom. Le focus revient au bouton déclencheur s’il est encore connecté et focalisable, sinon au marqueur portant le même `data-property-id`.

Après déploiement, recetter sur smartphone réel l’ouverture au tactile et au clavier, la part de carte visible, le bouton de retour, Échap avec clavier externe, la restauration du focus après une modification qui recrée les marqueurs, ainsi que la conservation du centre, du zoom et des filtres. Vérifier aussi les valeurs inconnues et l’absence de notes dans la popup. Cette recette reste requise pour clore #67 ; les tests automatisés ne prétendent pas la remplacer.

### Détection des photos d’annonces

La version API/docs 1.8.0 ajoute la détection à la demande des URL de photos dans le HTML public d’une annonce, depuis la fiche du bien ou via MCP. Une blacklist intégrée bloque les destinations locales, privées, de métadonnées et sensibles ; HTTPS, les redirections, les timeouts et les tailles de réponse sont contrôlés. Pour ajouter des domaines à bloquer, renseigner `LISTING_PHOTO_BLOCKED_DOMAINS` dans `wrangler.jsonc` avec une liste séparée par des virgules, puis committer et déployer : `wrangler.local.jsonc` est régénéré depuis ce fichier. Une valeur vide conserve la blacklist intégrée ; il n’existe pas de whitelist.

La détection ne modifie pas le bien et ne télécharge pas les images candidates dans le Worker. Après déploiement, recetter sur une annonce publique réelle la détection, les redirections, le rendu et le repli des miniatures, la sélection puis la confirmation dans l’UI, ainsi que l’absence d’accès aux adresses internes. Utiliser un bien et une annonce de test sans donnée personnelle ; ne mettre aucun cookie, token ou URL signée dans la configuration ou les tests.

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

### Prototype PRIM autonome

La page [`prototypes/prim-playground.html`](../prototypes/prim-playground.html) permet de tester le token et les paramètres Navitia hors de Tanière. Elle reproduit le trajet de référence du script Python validé, avec les mêmes coordonnées, la prochaine journée ouvrée à 08:00, `count=3` et les modes `walking[]`. Le navigateur impose son propre `User-Agent`.

Ce prototype ne fait pas partie du build et ne remplace pas la recette dans l’application. Les anciens scripts de benchmark BAN/MOTIS sont conservés uniquement comme archives inactives ; la commande npm associée a été retirée.

## 6. Coffre PRIM et récupération

Le bootstrap crée ou réutilise la clé AES locale et le secret `CREDENTIALS_KEK` de chaque environnement. Le token PRIM saisi dans l’UI est chiffré avec cette clé dans D1. Une installation existante conserve ses fichiers et son secret pour garder le token lisible.

Si un fichier local est perdu, le restaurer depuis sa sauvegarde privée. Une rotation n’est envisagée qu’après acceptation explicite de la perte des anciennes données chiffrées et d’une nouvelle saisie du token :

```bash
node bootstrap.mjs --rotate-credentials-key
```

Cette option demande confirmation et remplace les clés locales et distantes concernées. Ne pas supprimer les fichiers de coffre pour contourner cette confirmation.

## 7. Administration GitHub et recette restante

Dans `Settings > Branches > Branch protection rules` pour `main`, exiger le check `verify` de la CI, une pull request et l’interdiction des force-push/suppressions. Il n’y a plus de GitHub App de fusion, de secrets Cloudflare GitHub ou de workflows de déploiement à administrer.

Avant usage réel, recetter encore :

- la recette PRIM réelle en préproduction : token, géocodage Navitia, trajets multimodaux, quotas et erreurs ; valider séparément la marche seule avant d’activer `PRIM_WALK_VERIFIED` ;
- MCP Inspector puis les connecteurs Vibe Work web et Android ;
- l’installation PWA et le partage sur les appareils cibles ;
- la navigation clavier, les cibles tactiles, les contrastes et l’absence de débordement de 320 à 1440 px sur navigateur réel ;
- les alertes 5xx et files en échec ;
- l’application de la politique manuelle de rétention et de suppression sécurisée des exports locaux, décrite dans [le guide de restauration](./restore-d1.md).
