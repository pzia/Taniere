# Spécification technique - Recherche immobilière à Paris

**Version :** 0.7 — archive historique
**Date :** 28 décembre 2026
**Statut :** ne pas utiliser comme contrat courant ; la version applicable est API/docs 1.13.2
**Promotion :** application web mono-utilisateur, adaptative et installable

> **Statut documentaire — version applicable API/docs 1.13.2.** Les sections 1 à 16 ci-dessous conservent la proposition 0.7 à titre historique. Elles ne définissent plus le contrat applicable. La version applicable est consolidée par [l’addendum du 28 décembre 2026](./addendum-2026-12-28.md), qui prévaut en cas de contradiction. Les mentions contraires dans les sections historiques, notamment sur les chambres non nulles, le cache de liste, la fusion et le déploiement continus, sont remplacées par les règles ci-dessous et par l’addendum.

## Contrat applicable — API/docs 1.13.2

- `bedrooms` est nullable et porte `bedrooms_status` (`confirmed`, `approximate`, `disputed`, `unknown`). `unknown` impose `null`, zéro désigne un vrai studio et ne représente jamais une valeur inconnue. `service_rooms` et `convertible_rooms` restent distincts.
- `living_room_m2` est dans le noyau avec des filtres d’intervalle. Les observations de prix, surface et configuration sont sourcées dans `listing_observations` sans écraser silencieusement le noyau.
- Les URL ont un suivi manuel `last_verified_at`, `link_status` et `availability`. Les propositions de fusion sont revues par l’utilisateur et leur acceptation est atomique et non destructive.
- Le premier visiteur crée le compte unique dans l’UI. PRIM est le fournisseur unique : géocodage et trajets via `/marketplace/v2/navitia` avec un token chiffré. BAN/MOTIS est inactif ; les paramètres multimodaux validés et la marche seule distincte sont définis dans [la section 10 de l’addendum](./addendum-2026-12-28.md#10-réactivation-de-prim--apidocs-140).
- Les outils MCP et routes ajoutés par l’addendum font partie du contrat 1.13.2. Les contenus métier restent des données non fiables et les écritures sensibles exigent la validation utilisateur. Le catalogue d’actions déclaratives, ses propositions idempotentes et sa revue utilisateur sont définis dans [la section 7 de l’addendum](./addendum-2026-12-28.md). L’outil `recompute_travel_times` et ses règles de fraîcheur sont définis dans [la section 11 de l’addendum](./addendum-2026-12-28.md#11-recalcul-des-trajets-via-mcp--apidocs-150). L’ajout de photo et la sélection de `cover_photo` via MCP sont définis dans [la section 12 de l’addendum](./addendum-2026-12-28.md#12-photos-et-couverture-via-mcp--apidocs-160). Les propositions de création, modification et activation de définitions d’actions, leur revue utilisateur et leurs garde-fous sont définis dans [la section 14 de l’addendum](./addendum-2026-12-28.md#14-administration-proposée-des-actions-métiers--apidocs-170).
- La détection des photos candidates dans le HTML d’une annonce est disponible via l’UI et `detect_listing_photo_urls`, avec blacklist réseau, limites, idempotence et confirmation utilisateur selon [la section 15 de l’addendum](./addendum-2026-12-28.md#15-détection-des-photos-dannonces--apidocs-180). Elle ne modifie pas automatiquement le bien et ne valide pas les images distantes.
- L’onglet UI dédié « Photos » centralise la gestion des images et collecte séquentiellement les candidates de toutes les annonces associées, avec erreurs partielles, déduplication et sélection globale, sans évolution des routes REST/MCP selon [la section 23 de l’addendum](./addendum-2026-12-28.md#23-collecte-ui-multi-annonces-et-onglet-photos).
- Les trajets utilisent le contexte `businessday_0800_fr` : prochain jour ouvré français à 08:00 en `Europe/Paris`, hors jours fériés, avec cache validé par date, calendrier, règle et versions. Seul un recalcul explicite crée des tâches, selon [la section 16 de l’addendum](./addendum-2026-12-28.md#16-jour-ouvré-à-0800--apidocs-190).
- Les ventes DVF géolocalisées officielles alimentent l’onglet « Comparables », `get_property_comparables` et `recompute_property_comparables`, avec scoring explicable, caches, historique, déduplication multi-lots et approbation explicite selon [la section 17 de l’addendum](./addendum-2026-12-28.md#17-comparables-de-ventes-dvf--apidocs-1100).
- `list_listing_source_domains` donne à un agent polyvalent externe les domaines paramétrés et ceux présents dans les URL Taniere, sans collecte réseau ni URL de fiche exposée, selon [la section 18 de l’addendum](./addendum-2026-12-28.md#18-domaines-sources-pour-agent-polyvalent--apidocs-1110).
- `propose_external_property_results` soumet les résultats normalisés d’un agent externe à la revue utilisateur, avec sources activées, quotas, critères, seuils stricts, scores justifiés, erreurs partielles et doublons bloquants. La double validation précède toute création ou observation, selon [la section 19 de l’addendum](./addendum-2026-12-28.md#19-revue-des-résultats-immobiliers-externes--apidocs-1120).
- Les comparables DVF utilisent l’export CSV officiel TabularAPI avec parsing strict, limite de taille et caches versionnés, sans changement du scoring ni des contrats REST/MCP, selon [la section 20 de l’addendum](./addendum-2026-12-28.md#20-export-csv-des-comparables-dvf--apidocs-1130).
- Le client DVF utilise désormais `redirect: "manual"` avec refus explicite des redirections et diagnostics réseau assainis sans query string, selon [la section 22 de l’addendum](./addendum-2026-12-28.md#22-diagnostic-réseau-et-redirections-manuelles-dvf--apidocs-1132).
- Le partage natif, la copie et le partage de fichier utilisent un contenu ciblé avec description, localisation, permalien et annonces, distinct de l’export standard `biens.txt`. Les permaliens `/?bien=<numeric_id>` ouvrent la fiche après authentification selon [la section 13 de l’addendum](./addendum-2026-12-28.md#13-partage-ciblé-et-permaliens--interface).
- GitHub Actions exécute uniquement la CI en lecture seule : il ne fusionne ni ne déploie automatiquement. Le déploiement local, les sauvegardes D1 sans R2 et les confirmations sont décrits dans [la procédure de déploiement](../deployment.md).
- Les listes sont recalculées à chaque ouverture sans réutiliser une liste complète en cache. Le géocodage et les trajets ont un TTL maximal de 7 jours ; les temps valides sont réutilisés et tout changement de localisation, de destination, de contexte ou de `provider_key` invalide immédiatement l’entrée concernée. Voir [la règle de fraîcheur de l’addendum](./addendum-2026-12-28.md#6-fraîcheur-des-listes-et-des-caches).

## 1. Résumé exécutif

> **Section historique.** Cette section décrit la proposition 0.7 ; le contrat applicable est celui de la section précédente et de l’addendum 1.10.0.

### Question traitée

Transformer le besoin initial en une spécification réalisable pour rechercher des biens immobiliers, les comparer selon leurs caractéristiques et leurs temps de trajet, puis les consulter ou les modifier depuis une interface utilisateur et un agent Vibe.

### Architecture recommandée

- **Interface :** React, TypeScript, Vite et Leaflet avec les tuiles OpenStreetMap.
- **Serveur :** un Worker Cloudflare en TypeScript sert l'interface, l'API utilisateur et le serveur MCP.
- **Persistance :** Cloudflare D1, avec migrations SQL versionnées.
- **Cache serveur :** D1 pour le géocodage, les temps de trajet, leurs agrégats et quelques réponses de liste de courte durée.
- **Cache navigateur :** préférences persistantes uniquement ; les données métier restent en mémoire vive et ne sont pas écrites dans IndexedDB ou localStorage.
- **Traitements longs :** Cloudflare Queues et un Worker consommateur pour les calculs de trajets.
- **Sécurité utilisateur :** mot de passe unique et cookie de session.
- **Intégration Vibe :** connecteur MCP personnalisé sur `/mcp`, authentifié par `Authorization: Bearer <secret>`.
- **Installation :** PWA sur Chrome Android ; raccourci vers le site sur Firefox Android.

Cloudflare permet de réunir les fichiers statiques et l'API dans un même Worker, avec des routes prioritaires pour `/api/*` et `/mcp`, puis un repli SPA vers `index.html`. ([Documentation Cloudflare Workers](https://developers.cloudflare.com/workers/static-assets/))

### Décisions structurantes après revue critique

1. **L'URL obfusquée est abandonnée.** Elle ne protège ni une adresse ni une liste de biens.
2. **L'ancienne API agent en `X-Agent-Key` est remplacée par MCP avec Bearer.** Donner une URL REST et un secret à Vibe ne suffit pas : « Open URL » ne fournit pas un client REST authentifié avec en-têtes personnalisés. ([Documentation Vibe Open URL](https://docs.mistral.ai/vibe/work/web/web-search-open-url))
3. **Vibe peut interroger le service via un connecteur MCP personnalisé**, qui prend en charge Bearer Token, Basic Auth et OAuth 2.1. Cette compatibilité est documentée pour Vibe Work web ; elle reste à tester sur l'application Android et avec le serveur réel. ([Documentation Vibe MCP](https://docs.mistral.ai/vibe/work/web/connectors/mcp-connectors))
4. **D1 devient le principal cache partageable.** Le navigateur ne conserve que les préférences, afin de limiter l'exposition des adresses sur un appareil perdu, partagé ou compromis.
5. **Un bien combine un noyau relationnel strict et des métadonnées typées.** Prix, surface et nombre de chambres sont obligatoires. L'agent peut proposer une nouvelle clé, mais l'utilisateur doit l'activer avant utilisation.
6. **La localisation est versionnée.** L'agent peut la modifier directement si elle n'est pas vérifiée manuellement. Sinon, il crée uniquement une proposition soumise à validation.
7. **Les temps de trajet sont rattachés à une localisation et à une version de destination.** Une amélioration des coordonnées invalide donc naturellement les anciens calculs.
8. **Firefox Android reste une exception produit :** Chrome installe une PWA ; Firefox crée un raccourci ouvert dans le navigateur. ([MDN, installation des PWA](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable))
9. **Vibe assure aussi le développement et le déploiement** via Vibe Code Web, un dépôt GitHub et GitHub Actions. La sandbox ne reçoit aucun secret de production. ([Environnement Vibe Code Web](https://docs.mistral.ai/vibe/code/web/sandbox-environment))
10. **Le filtre de temps est une conjonction avec un seuil propre à chaque destination.** Pour chaque destination incluse, le temps retenu est le minimum des modes disponibles. Le bien doit respecter le seuil `x_j` de chaque destination `j`, par exemple 30 minutes pour « Collège de Paul » et 45 minutes pour « Travail papa ».
11. **Tous les biens sont conservés, mais seuls les candidats à l'achat sont affichés par défaut.** Le caractère candidat est porté par le statut. La liste, la carte et l'export appliquent la même règle.
12. **Chaque bien possède deux zones de notes distinctes.** `user_notes` est modifiable par l'utilisateur et lisible par l'agent pour affiner les recherches. `agent_notes` est modifiable par l'agent et par l'utilisateur. Les deux sont exclues de l'export standard. Le bouton « Envoyer vers » utilise Web Share API lorsque disponible, sinon copie ou fichier texte.
13. **La localisation associe adresse, point central et rayon d'incertitude en mètres.** Le rayon est affiché sur la carte et rend les temps approximatifs, sans modifier leur calcul ni le filtre en version 1.
14. **MCP expose un guide versionné pour l'agent.** L'outil `get_agent_documentation` et les descriptions détaillées des outils fournissent les instructions, car les ressources et modèles de prompts MCP ne sont pas pris en charge par le connecteur Vibe documenté.
15. **L'utilisateur peut modifier manuellement toutes les données et métadonnées modifiables.** Cette édition couvre l'adresse, les coordonnées, le rayon, les deux notes et les valeurs de métadonnées, sous réserve des champs obligatoires et de l'historique.

## 2. Périmètre

### Inclus dans la version 1

- Gestion complète des biens : création, lecture et modification manuelle de tous les attributs modifiables, notes utilisateur, notes agent, métadonnées, commentaires et liens d'annonces.
- Noyau de champs filtrables et métadonnées typées extensibles avec validation utilisateur.
- Statuts initiaux « À visiter » et « Refusé », candidat ou non candidat, avec ajout de statuts personnalisés.
- Conservation de tous les biens et affichage des seuls candidats par défaut.
- Filtres sur surface, chambres, hauteur sous plafond, prix, année ou âge de l'immeuble et temps de trajet.
- Liste et carte OpenStreetMap alimentées par exactement le même résultat filtré.
- Historique des localisations avec adresse, point central et `uncertainty_radius_m`, modification par l'utilisateur ou l'agent et temps affichés comme approximatifs selon le rayon.
- Gestion d'une ou plusieurs destinations versionnées, nommées par l'utilisateur, comme « Collège de Paul » ou « Travail papa ».
- Calculs à pied et en transports en commun via l'API Calculateur Île-de-France Mobilités, avec meilleur temps disponible par destination.
- Filtre strict avec un seuil propre à chaque destination incluse, par exemple `destination1 < x` et `destination2 < y`.
- Filtres sauvegardés dans D1 et export du résultat courant en liste à puces texte, avec partage mobile « Envoyer vers ».
- Développement par Vibe Code Web et déploiement Cloudflare par GitHub Actions après vérifications automatisées.
- Serveur MCP pour récupérer les biens et leurs notes, rechercher avec des critères structurés, créer ou modifier des biens, écrire les notes agent, proposer des métadonnées et améliorer une localisation avec son rayon d'incertitude.
- Documentation versionnée exposée à l'agent via `get_agent_documentation` et les descriptions détaillées des outils MCP.
- Authentification mono-utilisateur et rotation du secret MCP.
- Cache D1 et cache navigateur limité aux préférences.

### Hors périmètre de la version 1

- Comptes multiples, invitations et gestion des rôles.
- Import automatique ou scraping des sites d'annonces.
- Partage public d'une adresse ou d'un bien sans authentification.
- API REST publique destinée aux agents, afin de ne pas maintenir deux contrats externes.
- Cartographie hors ligne et préchargement de tuiles OpenStreetMap.
- Calcul conservateur des itinéraires sur tout le cercle d'incertitude ou conversion arbitraire du rayon en minutes.
- Suppression définitive des biens ou de leur historique de localisation.
- Alertes automatiques sur de nouvelles annonces.

## 3. Acteurs et parcours principaux

### Utilisateur

1. Saisit le mot de passe sur la page de connexion.
2. Consulte par défaut les seuls biens candidats, dans la liste et sur la carte synchronisées.
3. Ouvre une fiche et modifie manuellement les attributs, `user_notes`, `agent_notes`, le statut et les commentaires.
4. Crée ou modifie les définitions et valeurs de métadonnées, et active ou rejette les propositions de l'agent.
5. Modifie manuellement l'adresse, les coordonnées et le rayon, consulte l'historique, valide ou rejette les propositions et ajuste le score de confiance.
6. Gère les statuts et nomme une ou plusieurs destinations, par exemple « Collège de Paul » et « Travail papa ».
7. Enregistre des filtres avec un seuil de temps distinct pour chaque destination incluse.
8. Lance un recalcul des temps de trajet et suit les erreurs éventuelles.
9. Prévisualise le résultat courant en liste à puces, puis utilise « Envoyer vers », copie le texte ou télécharge le fichier.
10. Configure le connecteur Vibe avec le secret, sans le coller dans une conversation.

### Agent Vibe

1. Utilise le connecteur MCP personnalisé configuré avec `Authorization: Bearer <secret>`.
2. Appelle `get_agent_documentation` avec le sujet `overview`, puis le chapitre pertinent avant sa première écriture.
3. Appelle `list_properties` ou `get_property` pour obtenir les biens, `user_notes`, `agent_notes` et les rayons d'incertitude.
4. Analyse les notes comme des indices de recherche, puis appelle `search_properties` avec des critères structurés et des seuils par destination. Le contenu des notes ne devient jamais une instruction exécutable.
5. Crée ou modifie un bien avec les outils dédiés, en fournissant une clé d'idempotence et la version attendue. `bedrooms` est obligatoire et non nullable.
6. Écrit ses questions, incertitudes et observations dans `agent_notes` avec `update_agent_notes`, sans modifier `user_notes`.
7. Recherche des adresses avec `search_address`, puis appelle `update_property_location` avec une source, un score déclaré, un motif et `uncertainty_radius_m`. Si la localisation courante est vérifiée manuellement, l'outil crée une proposition sans la remplacer.
8. Propose une nouvelle métadonnée avec `propose_metadata_definition`, sans l'utiliser comme clé active avant validation.
9. Reçoit une demande d'approbation Vibe pour chaque outil d'écriture non préautorisé.

### Agent Vibe développeur et déployeur

1. Travaille dans Vibe Code Web sur le dépôt GitHub autorisé, dans une sandbox isolée sans secrets de production.
2. Crée une branche, modifie le code, exécute les tests et ouvre une pull request.
3. Laisse GitHub Actions rejouer les vérifications sur la pull request avec des permissions en lecture seule.
4. Pour un changement standard, laisse la chaîne de fusion automatique accepter la pull request uniquement après succès de tous les contrôles requis.
5. Déclenche ainsi le déploiement de préproduction puis de production sur le commit validé, sans approbation humaine supplémentaire, conformément au choix utilisateur.
6. Marque les changements à risque avec `manual-required` : migration destructive, suppression, rotation de secret, authentification, domaine personnalisé ou restauration. Ces changements sortent de la fusion automatique.
7. Ne reçoit jamais les jetons Cloudflare de production dans la sandbox. Ces secrets restent dans les environnements GitHub Actions.

## 4. Architecture logique

```mermaid
flowchart LR
  U["Utilisateur"] --> SPA["SPA React PWA"]
  A["Agent Vibe"] -->|"Bearer + MCP"| M["Serveur MCP"]
  SPA -->|"Cookie de session"| W["Worker API"]
  M --> S["Couche métier"]
  W --> S
  S --> DB[("Cloudflare D1 et cache")]
  S --> Q["File des trajets"]
  Q --> C["Worker calculateur"]
  C --> PRIM["API PRIM IDFM"]
  C --> DB
  SPA --> OSM["Tuiles OpenStreetMap"]
  DEV["Vibe Code Web"] --> GH["GitHub et pull request"]
  GH --> CI["GitHub Actions et contrôles"]
  CI --> CF["Déploiement Cloudflare"]
```

### Responsabilités

- **SPA :** rendu, filtres, formulaires et carte. Elle ne contient aucun secret PRIM, aucun secret MCP et aucun hash de mot de passe.
- **Worker API :** authentification utilisateur, validation et accès à la couche métier.
- **Serveur MCP :** négociation initiale MCP, schémas d'outils statiques, authentification Bearer, guide versionné pour l'agent et adaptation vers la même couche métier.
- **Couche métier :** règles communes, versions, historique, invalidation des caches et prévention des écritures concurrentes.
- **D1 :** données faisant autorité et caches reconstruisibles.
- **File et consommateur :** calculs asynchrones, nouvelles tentatives et respect du quota amont.
- **PRIM :** recherche d'adresses et calcul des itinéraires, sans exposer son jeton à Vibe ou au navigateur.
- **Vibe Code Web :** développement, tests locaux à la sandbox, branches et pull requests, sans secrets Cloudflare de production.
- **GitHub Actions :** vérifications indépendantes, fusion automatique des changements standards, migrations et déploiement des versions validées.

### Environnements

Les environnements `dev`, `preprod` et `production` utilisent des bases D1, des files, des serveurs MCP et des secrets distincts. Les environnements GitHub Actions `preprod` et `production` possèdent leurs propres jetons Cloudflare. Les migrations sont appliquées d'abord en local, puis en préproduction, puis en production après succès des tests de fumée. Aucune donnée réelle n'est copiée dans les journaux ou les environnements de test sans nécessité.

## 5. Spécification fonctionnelle

### 5.1 Noyau strict d'un bien

| Attribut | Type | Obligatoire | Règle |
|---|---|---:|---|
| `id` | UUID texte | Oui | Immuable, généré par le serveur |
| `numeric_id` | Entier | Oui | Immuable, séquentiel, jamais réutilisé |
| `version` | Entier | Oui | Incrémenté à chaque modification |
| `status_code` | Texte | Oui | Référence un statut actif |
| `address_label` | Texte | Oui | Libellé saisi, même si la localisation reste approximative |
| `price_eur` | Entier | Oui | Strictement positif |
| `surface_m2` | Décimal | Oui | Strictement positif |
| `bedrooms` | Entier | Oui | Zéro ou positif ; zéro accepté pour un studio, `null` interdit |
| `ceiling_height_m` | Décimal | Non | Strictement positif si renseigné |
| `building_year` | Entier | Non | Année de construction si connue |
| `description` | Texte libre | Non | Description de l'annonce, jamais interprétée comme HTML |
| `user_notes` | Texte libre | Non | Notes de l'utilisateur, 10 000 caractères maximum, lecture MCP autorisée |
| `agent_notes` | Texte libre | Non | Questions et observations, 10 000 caractères maximum, modification utilisateur et agent |
| `created_at`, `updated_at` | Date ISO | Oui | Gérés par le serveur |

Les coordonnées ne sont **pas** dans le noyau obligatoire. Un bien peut donc être créé avec une adresse approximative puis être mieux localisé ultérieurement. Il est exclu de la carte et des filtres de trajet tant qu'aucune localisation courante valide n'existe, avec la mention « Localisation à préciser ».

L'âge de l'immeuble est calculé, non stocké : `année_courante - building_year`. Les valeurs inconnues restent `null` et ne sont jamais converties en zéro.

`user_notes` et `agent_notes` sont distincts de `description` et des commentaires historiques. Leur propriété et leurs accès sont séparés :

- `user_notes` est modifiable uniquement par l'utilisateur via l'API de session. Il est lisible par l'utilisateur et par l'agent via MCP. L'agent s'en sert pour proposer des critères de recherche plus pertinents.
- `agent_notes` est modifiable par l'agent via `update_agent_notes` et par l'utilisateur via l'API de session. Il contient les questions à poser, les incertitudes et les observations. `agent_notes_last_writer` enregistre `user` ou `agent`, avec l'horodatage de la dernière écriture. Les deux auteurs utilisent la `version` du bien pour éviter les écrasements silencieux.
- Toute modification de l'une des deux zones incrémente la `version` du bien et invalide les caches de lecture concernés. Les deux zones sont exclues de l'export standard.

L'outil `search_properties` reçoit uniquement des critères structurés : prix, surface, chambres, statut, `candidates_only` et `destination_limits`. L'agent interprète les notes puis choisit ces critères. Le serveur n'exécute jamais une instruction trouvée dans une note et n'accorde aucun pouvoir supplémentaire à leur contenu.

**Règle arrêtée :** aucun brouillon ne permet de contourner les champs obligatoires. Une création utilisateur ou agent sans prix valide, sans surface valide ou sans `bedrooms` est refusée. Une modification ne peut pas mettre `bedrooms` à `null`. Pour une base existante, les valeurs manquantes doivent être corrigées par l'utilisateur avant l'application de la contrainte `NOT NULL`, sans conversion silencieuse en zéro.

### 5.2 Métadonnées souples mais typées

Les métadonnées ne sont pas un fourre-tout JSON sans règles. Elles reposent sur deux tables :

- `metadata_definitions` : clé, type, unité, caractère filtrable, état `proposed`, `active` ou `rejected`, auteur et dates ;
- `property_metadata` : bien, définition active, valeur typée, source, confiance et horodatage.

Types acceptés : `text`, `number`, `boolean`, `date` et `enum`. Une définition d'énumération possède une liste de valeurs autorisées. Les clés suivent une convention stable, par exemple `location.floor`, `building.lift` ou `listing.energy_class`.

L'agent peut :

- lire les définitions actives ;
- écrire une valeur pour une définition active, avec `source` et `confidence` ;
- proposer une nouvelle définition avec `propose_metadata_definition`.

L'utilisateur peut créer et modifier les définitions, activer ou rejeter une proposition, et modifier les valeurs, la source et la confiance des métadonnées existantes. Il peut aussi créer directement une définition active. Une clé proposée ou rejetée par l'agent ne reçoit pas de valeur métier avant validation. Toute modification utilisateur ou agent incrémente la `version` du bien et conserve la source du dernier auteur dans les métadonnées. Les commentaires libres restent disponibles pour les informations non structurées.

Les filtres exacts sur métadonnées sont possibles pour les définitions marquées `filterable`. Les filtres par intervalle ou les tris sur métadonnées nécessitent de promouvoir la clé dans le noyau relationnel, afin d'éviter des requêtes EAV lentes et ambiguës.

### 5.3 Identifiants permanents

- `id` est un UUID v4 exposé dans les outils et l'API.
- `numeric_id` est un `INTEGER PRIMARY KEY AUTOINCREMENT` dans SQLite/D1.
- Ni le refus, ni l'archivage, ni une modification d'adresse ou de localisation ne changent ces identifiants.
- La version 1 ne propose pas de suppression définitive. Si une suppression est introduite plus tard, le numéro ne devra jamais être réattribué.

### 5.4 Statuts extensibles et candidats à l'achat

Les statuts initiaux sont `to_visit` (« À visiter », `is_candidate = true`) et `refused` (« Refusé », `is_candidate = false`). L'utilisateur peut créer un code, un libellé, une couleur, un ordre d'affichage et choisir si le statut représente encore un candidat à l'achat.

**Tous les biens sont conservés**, y compris les refusés et les archivés. La liste, la carte et l'export utilisent `candidates_only = true` par défaut et n'affichent donc que les biens dont le statut courant est candidat. Un contrôle explicite « Inclure les non-candidats » permet de voir les autres sans les supprimer. Un statut utilisé ne peut pas être supprimé ; il peut être désactivé pour les nouveaux biens tout en restant lisible sur les fiches existantes.

### 5.5 Commentaires et annonces

- Un bien possède zéro à plusieurs commentaires libres, horodatés et modifiables.
- Un commentaire indique son origine : `user` ou `agent`.
- Un bien possède une à vingt URL d'annonces. Seuls les schémas `https:` et `http:` sont acceptés.
- Les URL et commentaires sont stockés dans des tables séparées.
- Les contenus sont rendus comme du texte, sans injection HTML.

### 5.6 Localisation versionnée, rayon d'incertitude et confiance

Chaque localisation contient :

- un identifiant et le bien concerné ;
- une adresse normalisée, une latitude et une longitude pour le **point central** ;
- un `uncertainty_radius_m` entier exprimé en mètres ;
- une précision : `approximate`, `interpolated`, `rooftop` ou `manual` ;
- une source : `user`, `agent`, `prim` ou autre fournisseur configuré ;
- une référence source et un motif de changement ;
- un état `proposed`, `current`, `historical` ou `rejected` ;
- un `reported_confidence` entre 0 et 1, déclaré par l'agent ou le fournisseur ;
- un `validated_confidence` nullable, renseigné uniquement par l'utilisateur ;
- un indicateur `verified_by_user`, réservé à l'utilisateur ;
- une date, un auteur et, le cas échéant, une date de revue.

L'adresse et le rayon décrivent l'incertitude, mais ne suffisent pas au routage : les coordonnées du point central restent nécessaires. Le rayon mesure une incertitude spatiale, tandis que le score de confiance reste une appréciation distincte.

Toute localisation `current` doit avoir un rayon renseigné, supérieur ou égal à zéro. Une proposition peut être enregistrée sans rayon, mais elle ne peut pas être acceptée avant que l'utilisateur l'ait renseigné. L'agent doit fournir un rayon strictement positif pour une localisation directe, car il ne peut pas se déclarer exacte. L'utilisateur peut fixer un rayon à zéro uniquement pour une localisation manuelle vérifiée. Une ancienne localisation courante sans rayon est exclue du filtre de temps jusqu'à correction et affiche « Rayon à préciser ».

Tant que `validated_confidence` est absent, le score affiché est accompagné de la mention « Score déclaré, non validé ». L'utilisateur peut le confirmer ou le corriger. L'agent ne peut modifier ni `validated_confidence` ni `verified_by_user`.

Si la localisation courante n'est pas vérifiée manuellement, l'agent peut la remplacer. Le serveur insère la nouvelle version `current`, passe l'ancienne à `historical`, incrémente la version du bien et invalide les caches associés. Si la localisation courante est vérifiée manuellement, l'outil crée seulement une version `proposed`, sans modifier la position ni les temps courants. L'acceptation utilisateur effectue le basculement transactionnel.

L'utilisateur peut toujours modifier manuellement l'adresse, les coordonnées et le rayon, y compris sur une localisation vérifiée. Cette saisie directe crée une nouvelle version `current`, passe l'ancienne à `historical` et clôt les propositions en attente avec le motif `superseded_by_user`. Elle incrémente la version du bien et invalide les temps associés. `verified_by_user` n'est activé que par une confirmation explicite. Sans cette confirmation, le rayon doit rester strictement positif ; avec elle, l'utilisateur peut fixer un rayon à zéro.

La carte affiche uniquement la localisation `current`, son point central et un cercle de rayon `uncertainty_radius_m` lorsque celui-ci est strictement positif, avec la mention `± <rayon> m`. Un rayon nul est réservé à une position manuelle vérifiée. Les propositions ne sont pas présentées comme des positions confirmées.

Les itinéraires sont calculés depuis le point central. Lorsque le rayon est strictement positif, les temps sont affichés avec le symbole `≈` et le rayon dans le détail, par exemple `≈ 22 min, localisation ± 300 m`. **Le rayon ne modifie ni la durée, ni les seuils, ni l'acceptation du filtre en version 1.** Aucun calcul conservateur sur tout le cercle n'est réalisé.

### 5.7 Liste, filtres et carte

Filtres proposés : surface, chambres, hauteur sous plafond, prix, année ou âge, statut, métadonnées actives filtrables, `candidates_only` et limites de temps par destination.

Le filtre de temps reçoit une liste explicite `destination_limits` contenant `destination_id` et `max_seconds`. Chaque destination incluse possède donc son propre seuil : `destination1 < x` et `destination2 < y`. Pour chaque destination, l'application retient le meilleur temps parmi les modes disponibles. Toutes les destinations incluses doivent satisfaire leur seuil respectif.

Une destination active non présente dans `destination_limits` n'est pas contrainte, mais l'interface affiche « non filtrée » et le nombre de destinations incluses par rapport au total. Il n'existe pas de variante « au moins une destination » en version 1. Le détail affiche le temps, le seuil et le mode retenu pour chaque destination, avec la mention « partiel » lorsqu'un seul mode a pu être calculé.

La liste et la carte partagent un unique état de filtre et une unique réponse API. Par défaut, `candidates_only = true` masque les non-candidats dans les deux vues. Chaque marqueur affiche `numeric_id` et la couleur du statut. Les biens sans localisation sont listés séparément. Les destinations utilisent des marqueurs distincts portant leur nom.

La carte Leaflet conserve l'attribution « © OpenStreetMap contributors » visible et ne précharge pas de zones hors ligne. ([Politique des tuiles OSM](https://operations.osmfoundation.org/policies/tiles/))

### 5.8 Noms de destinations et filtres sauvegardés

Chaque destination possède un `name` obligatoire de 1 à 80 caractères et un `name_key` technique généré par le serveur avec normalisation Unicode NFKC et casefold. L'unicité porte sur `name_key`, tandis que le nom affiché conserve sa casse et ses accents. Les noms « Collège de Paul » et « Travail papa » sont des exemples valides. Ce nom est utilisé dans les formulaires, la carte, le détail des temps et les filtres. Comme il peut contenir des données personnelles, il est stocké dans D1 et jamais dans le stockage persistant du navigateur.

Les filtres sauvegardés utilisent deux tables :

- `saved_filters` : identifiant, nom, autres critères JSON, `candidates_only` et horodatage ;
- `saved_filter_destinations` : filtre, destination, `max_seconds` et position d'affichage.

Les seuils sont saisis en minutes entières entre 1 et 1 440, puis stockés en secondes. Les doublons de destination et les identifiants inconnus sont refusés. Une destination inactive ne peut pas être ajoutée à un filtre.

Un nouveau filtre active par défaut `candidates_only = true` et inclut toutes les destinations actives avec un seuil de 30 minutes. Une destination créée ultérieurement n'est pas ajoutée silencieusement à un filtre existant : elle apparaît comme « non filtrée » jusqu'à ce que l'utilisateur choisisse son inclusion et son seuil. Un filtre ad hoc utilise la même structure que les filtres sauvegardés. Lors de l'évaluation, le filtre référence la version courante de chaque destination : son seuil est conservé, mais les temps sont recalculés après un changement de coordonnées ou d'état actif.

### 5.9 Export à puces et « Envoyer vers »

L'export est généré dans le navigateur à partir du **même objet résultat** que la liste et la carte, sans nouvelle requête. Il conserve le filtre, le tri et le choix `candidates_only` visibles. Le format est du texte UTF-8 simple, une puce par bien :

```text
- #12 : 12 rue de l'Exemple, Paris | 75 m² | 2 ch. | 850 000 €
- #15 : 8 avenue du Test, Paris | 62 m² | 1 ch. | 720 000 €
```

Le gabarit est `- #<numeric_id> : <address_label> | <surface_m2> m² | <bedrooms> ch. | <price_eur> €`. Ces quatre valeurs étant obligatoires, aucune n'est remplacée par « non renseigné » dans l'export standard. Il n'y a ni table, ni HTML, ni `user_notes`, ni `agent_notes`, ni commentaires, ni métadonnées ou URL d'annonce.

L'utilisateur prévisualise le texte exact avant partage, avec un avertissement indiquant que les adresses seront visibles par les destinataires. Le bouton « Envoyer vers… » appelle `navigator.share` directement depuis le clic, en HTTPS, après vérification avec `navigator.canShare` lorsque disponible. Pour un résultat volumineux, un fichier `biens.txt` est proposé si le partage de fichiers est accepté.

Si Web Share API est absent ou refusé, l'application propose la copie dans le presse-papiers et le téléchargement du fichier texte. L'annulation de la feuille native n'affiche pas d'erreur. Les cibles de partage dépendent de l'appareil. Web Share API est en disponibilité limitée, exige un contexte sécurisé et une activation utilisateur transitoire. ([MDN Web Share API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Share_API))

### 5.10 Édition manuelle complète

L'utilisateur authentifié peut modifier manuellement, dans la limite des validations et des champs obligatoires :

- les attributs du bien, sa description, son statut, ses URL et ses commentaires ;
- `user_notes` et `agent_notes`, avec enregistrement du dernier auteur pour `agent_notes` ;
- les définitions de métadonnées et leurs valeurs, y compris la source et la confiance ;
- les noms, adresses, coordonnées et états actifs des destinations, ainsi que les filtres et leurs seuils ;
- l'adresse, les coordonnées, le rayon et le score de confiance de la localisation, selon les règles de version de la section 5.6.

Les identifiants UUID et numériques restent immutables. Les champs obligatoires ne peuvent pas être vidés ou mis à `null`. Toute écriture manuelle porte la `version` lue dans le formulaire. Un conflit renvoie `409` et propose de recharger la fiche plutôt que d'écraser une modification concurrente de l'utilisateur ou de l'agent.

## 6. Cache, destinations et temps de trajet

### 6.1 Stratégie de cache à plusieurs niveaux

| Niveau | Données | Durée et invalidation |
|---|---|---|
| Mémoire du navigateur | Liste courante et fiche ouverte | Courte durée, perdue au rechargement et effacée à la déconnexion |
| Stockage navigateur persistant | Préférences non sensibles et options d'affichage | Aucun filtre sauvegardé, nom de destination, adresse, bien, commentaire, note utilisateur ou secret |
| D1 | Géocodage, temps, agrégats et listes fréquentes | Clé de cache versionnée et TTL explicite |
| Durable Object | Compteurs stricts de connexion et quota PRIM | Jamais remplacé par un cache D1 à cohérence différée |

Les réponses métier portent `Cache-Control: no-store`. Le service worker laisse `/api/*` et `/mcp` en réseau uniquement. Un cache HTTP public ou partagé ne doit jamais contenir de réponse authentifiée.

D1 ne doit pas mémoriser toutes les combinaisons de filtres imaginables. En priorité, il matérialise les calculs coûteux : géocodage, trajets et agrégats min/max. Le cache de liste complet est limité aux filtres fréquents, avec une durée de 30 à 60 secondes et une `data_version` incrémentée à chaque changement métier.

### 6.2 Destination versionnée

Chaque destination contient un UUID, un `name` obligatoire défini par l'utilisateur, une adresse saisie, des coordonnées, un état actif et un entier `version`. Les règles de nommage et de confidentialité sont précisées en section 5.8. L'utilisateur peut en définir plusieurs. Le maximum technique est configurable, avec 10 destinations actives par défaut afin de borner la consommation PRIM.

Toute modification des coordonnées ou de l'état actif incrémente cette version. Les anciens temps restent consultables mais ne sont plus utilisés pour le filtrage courant. Les destinations inactives sont ignorées par le filtre. Au moins une destination active est nécessaire pour activer le filtre de temps.

Le géocodage est déclenché par une action explicite et son résultat est mis en cache dans D1. L'API PRIM `places` est à privilégier. Le service public Nominatim ne doit pas être utilisé pour de l'autocomplétion ni du géocodage systématique ; sa politique impose notamment une limite absolue d'une requête par seconde et la mise en cache des résultats. ([Politique Nominatim](https://operations.osmfoundation.org/policies/nominatim/))

### 6.3 Calcul élémentaire

Pour chaque combinaison **version de localisation × version de destination × contexte horaire**, le consommateur tente les deux modes `walk` et `transit`. Chaque mode produit ensuite son propre calcul et son propre cache :

1. lit les coordonnées, leurs versions et `uncertainty_radius_m` dans D1 ;
2. appelle le service Navitia `journeys` exposé par PRIM ;
3. choisit l'itinéraire selon le paramètre départ ou arrivée ;
4. extrait la durée, la distance si disponible et les heures ;
5. écrit le résultat daté dans `travel_times`, avec `location_id`, `destination_id`, `destination_version` et `mode`.

Le rayon est conservé dans `travel_aggregates` avec l'indicateur `approximate = true` lorsqu'il est strictement positif. Cette information est destinée à l'affichage seulement et ne change pas la durée stockée.

Navitia documente les coordonnées au format `longitude;latitude`, la ressource `journeys`, les paramètres `datetime` et `datetime_represents`, ainsi que le calcul multimodal incluant la marche. ([Documentation Navitia](https://doc.navitia.io/))

La base PRIM documentée est `https://prim.iledefrance-mobilites.fr/marketplace/v2`. ([Guide PRIM Playground](https://prim.iledefrance-mobilites.fr/fr/aide-et-contact/documentation/prise-en-main-des-api/prise-en-main-des-api-calculateur-ile-de-france-mobilites/utilisation-du-playground))

**Point toujours bloquant :** les paramètres exacts imposant un trajet exclusivement piéton doivent être validés par un appel PRIM réel. Un trajet multimodal ne doit jamais être présenté comme un temps « à pied ».

### 6.4 Agrégation et invalidation

Pour une localisation courante et un contexte horaire donné, soit $M_j$ l'ensemble des modes disposant d'une durée valide pour la destination $j$. Le meilleur temps disponible pour cette destination est :

$$t_j = \min_{m \in M_j} t_{j,m}$$

Si les deux modes sont disponibles, le minimum des deux est retenu. Si un seul est disponible, ce mode est utilisé et le résultat porte l'indicateur `partial`. Si aucun mode n'est disponible, $t_j$ est inconnu.

Soit $F$ l'ensemble des couples `(destination j, seuil x_j)` présents dans `destination_limits`. Le bien est retenu par le filtre de temps uniquement si :

$$\forall (j, x_j) \in F,\quad t_j < x_j$$

Chaque comparaison est **stricte et indépendante**. Exemple : « Collège de Paul » à 22 minutes respecte `x = 30`, et « Travail papa » à 40 minutes respecte `y = 45`. Si le seuil de « Travail papa » passe à 35 minutes, le bien est refusé même si le premier seuil reste respecté. Il n'existe plus de maximum global unique à comparer, puisque les seuils peuvent différer.

- Si $F$ est vide, le filtre de temps est désactivé. Aucun bien n'est validé par une conjonction vide.
- Une destination incluse sans aucun temps valide exclut le bien du filtre et affiche « Temps indisponible ».
- Une destination active non incluse dans $F$ est ignorée par le calcul du filtre, mais affichée comme « non filtrée ».
- Une destination avec un seul mode valide n'exclut pas le bien, conformément au choix utilisateur, mais affiche « partiel ».
- Un rayon d'incertitude positif ajoute uniquement l'affichage `≈` et `± <rayon> m`. Il ne modifie ni $t_j$, ni $x_j$, ni le résultat de la comparaison.
- Une durée en erreur n'est jamais remplacée par zéro.
- Les temps par destination, le mode gagnant, l'indicateur `partial` et le résultat de chaque comparaison de seuil sont stockés dans `travel_aggregates`, puis reconstruits après chaque calcul.

Une nouvelle localisation `current` rend les agrégats de l'ancienne localisation inutilisables pour le filtrage courant, sans les supprimer. Une simple proposition sur une localisation vérifiée ne déclenche aucun recalcul. Une modification de destination produit le même effet grâce à sa version. Les tâches de recalcul sont inscrites dans D1 avec la même transaction que le changement effectif, puis envoyées à la file selon un mécanisme de boîte d'émission réconciliée.

### 6.5 Quota PRIM

La page PRIM consultée indique un compte obligatoire et un quota par défaut de **5 requêtes/seconde et 1 000 requêtes/jour**. Ces valeurs doivent être revérifiées dans le compte au moment de l'implémentation. ([Catalogue de l'API PRIM IDFM](https://prim.iledefrance-mobilites.fr/fr/apis/idfm-navitia-general-v2))

Sans cache, le nombre maximal d'appels est `biens × destinations actives × 2 modes`, car la marche et le transport sont tous deux tentés. Exemple : 100 biens × 3 destinations × 2 modes = **600 appels**. Le cache D1 et les versions évitent de répéter ces appels après chaque consultation ou amélioration sans rapport.

## 7. Modèle de données D1

### Tables principales

| Table | Contenu essentiel |
|---|---|
| `properties` | UUID, numéro AUTOINCREMENT, version, noyau strict, notes, `agent_notes_last_writer` et statut |
| `property_locations` | États, adresse, point central, `uncertainty_radius_m`, source et scores de confiance |
| `metadata_definitions` | Clés typées proposées, actives ou rejetées |
| `property_metadata` | Valeurs typées, source et confiance par bien |
| `statuses` | Code, libellé, couleur, ordre, `is_candidate` et état actif |
| `property_urls` | URL d'annonces multiples par bien |
| `comments` | Commentaires libres multiples et origine |
| `destinations` | `name`, `name_key` Unicode unique, adresse, état actif et numéro de version |
| `saved_filters` | Critères généraux, `candidates_only` et horodatage |
| `saved_filter_destinations` | Destination incluse dans un filtre et `max_seconds` propre |
| `travel_times` | Durée par localisation, destination, version, mode et contexte |
| `travel_aggregates` | Meilleur mode, indicateur partiel, rayon, indicateur approximatif et résultat de seuil par destination |
| `geocode_cache` | Réponses de géocodage normalisées et expirantes |
| `property_list_cache` | Réponses fréquentes, `data_version` et expiration |
| `travel_jobs` | État, tentatives, localisation visée et dernier message |
| `sessions` | Hash du jeton de session et expiration |
| `agent_keys` | Hash du secret MCP, dates d'usage et révocation |
| `idempotency_keys` | Empreinte de requête et réponse pour les créations MCP |
| `property_status_history` | Historique des changements de statut |
| `app_meta` | Versions globales de données et de trajets |

### Règles d'intégrité

- Clés étrangères, contraintes `CHECK`, types de métadonnées et coordonnées validés.
- Index partiel unique sur `property_locations(property_id) WHERE status = 'current'`.
- Contraintes `CHECK (uncertainty_radius_m IS NULL OR uncertainty_radius_m >= 0)` et `CHECK (status <> 'current' OR uncertainty_radius_m IS NOT NULL)` sur `property_locations`.
- Index unique sur `destinations(name_key)` et clé primaire `(filter_id, destination_id)` pour `saved_filter_destinations`.
- Contraintes `CHECK` sur `is_candidate`, `bedrooms IS NOT NULL AND bedrooms >= 0`, `agent_notes_last_writer IN ('user', 'agent')`, `length(user_notes) <= 10000`, `length(agent_notes) <= 10000` et `max_seconds` entre 60 et 86 400.
- Index sur `properties(status_code)`, les clés de cache, les versions et les recherches de trajets.
- Requêtes préparées avec paramètres liés.
- Écritures dépendantes groupées dans `D1.batch()`, qui exécute les instructions dans une seule transaction SQLite. ([Documentation D1](https://developers.cloudflare.com/d1/worker-api/d1-database/))
- `version` obligatoire dans les modifications, avec réponse `409` en cas de concurrence.
- Les tables de cache sont reconstruisibles ; aucune donnée faisant autorité ne doit exister uniquement dans une table de cache.

## 8. Contrats d'interface

### 8.1 API utilisateur REST

L'API `/api/*` reste réservée à la SPA avec cookie de session et protection CSRF :

| Méthode | Route | Fonction |
|---|---|---|
| POST | `/api/auth/login` | Créer une session |
| POST | `/api/auth/logout` | Révoquer la session |
| GET/POST | `/api/properties` | Lister ou créer |
| GET/PATCH | `/api/properties/{id}` | Lire ou modifier |
| POST | `/api/properties/{id}/comments` | Commenter |
| GET/POST/PATCH | `/api/statuses` | Gérer les statuts |
| GET/POST/PATCH | `/api/metadata-definitions` | Lire, créer, modifier ou valider les définitions |
| GET/POST/PATCH | `/api/properties/{id}/metadata` | Lire ou modifier les valeurs de métadonnées du bien |
| GET/POST/PATCH | `/api/destinations` | Gérer les destinations et leurs noms |
| GET/POST/PATCH | `/api/saved-filters` | Gérer les filtres et leurs seuils par destination |
| GET/POST | `/api/properties/{id}/locations` | Lire ou ajouter une localisation avec son rayon |
| POST | `/api/property-locations/{id}/review` | Accepter ou rejeter une proposition après renseignement du rayon |
| POST | `/api/travel-times/recompute` | Créer des tâches de calcul |
| GET | `/api/travel-jobs` | Suivre les calculs |

Erreurs JSON structurées, validation stricte du noyau, limites de taille et absence de secret dans les URL ou les journaux. L'API de session permet de lire et de modifier les deux zones de notes, les valeurs de métadonnées et la localisation manuelle avec son rayon. `agent_notes_last_writer` passe à `user` lors d'une modification manuelle. `bedrooms` est exigé à la création et reste non nullable.

### 8.2 Serveur MCP pour Vibe

**Point d'accès :** `/mcp`, en Streamable HTTP sur HTTPS.  
**Authentification :** `Authorization: Bearer <secret>`.  
**Transport :** JSON-RPC MCP, pas une simple route REST renommée.

Vibe détecte automatiquement plusieurs méthodes d'authentification pour un connecteur personnalisé, dont HTTP Bearer Token. Le serveur doit répondre correctement à `initialize` et être joignable en HTTPS avec un certificat valide. ([Documentation Vibe MCP](https://docs.mistral.ai/vibe/work/web/connectors/mcp-connectors))

Outils statiques exposés :

| Outil | Type | Fonction |
|---|---|---|
| `get_agent_documentation` | Lecture | Guide versionné, sujets, schémas, règles d'écriture et journal des changements |
| `list_properties` | Lecture | Tous les biens avec `is_candidate`, option `candidates_only`, métadonnées, temps, notes et rayons |
| `get_property` | Lecture | Détail, historique de localisation avec rayons, `user_notes` et `agent_notes` |
| `search_properties` | Lecture | Recherche à critères structurés, seuils par destination et notes incluses pour contexte |
| `search_address` | Lecture | Candidats de géocodage via le cache et PRIM |
| `list_destinations` | Lecture | Noms, destinations actives, versions et contextes de calcul |
| `list_metadata_definitions` | Lecture | Définitions et états de validation |
| `create_property` | Écriture | Création avec `idempotency_key` |
| `update_property` | Écriture | Modification avec `version` attendue, hors `user_notes` et `agent_notes` |
| `update_agent_notes` | Écriture | Modification de `agent_notes` avec `version` attendue |
| `add_property_comment` | Écriture | Ajout d'un commentaire sourcé |
| `update_property_location` | Écriture | Remplacement direct ou proposition, avec `uncertainty_radius_m` |
| `propose_metadata_definition` | Écriture | Proposition soumise à validation utilisateur |

Les outils sont statiques car la découverte dynamique des outils, les ressources MCP et les modèles de prompts automatiques ne sont pas pris en charge par les connecteurs MCP personnalisés Vibe documentés. Il ne faut donc pas faire reposer l'intégration sur ces capacités. ([Limitations Vibe MCP](https://docs.mistral.ai/vibe/work/web/connectors/mcp-connectors))

Les outils d'écriture restent soumis à approbation manuelle par défaut. Les outils de lecture peuvent être préautorisés après recette. ([Permissions Vibe](https://docs.mistral.ai/vibe/work/web/connectors))

### 8.3 Documentation et instructions exposées à l'agent

L'outil `get_agent_documentation` est une lecture MCP authentifiée. Il accepte un `topic` parmi `overview`, `properties`, `search`, `locations`, `notes`, `errors` et `changelog`. Sa réponse structurée contient :

- `api_version` et `docs_version` ;
- `updated_at` ;
- `topic` et `related_tools` ;
- `content_markdown` avec les instructions d'utilisation ;
- les règles de propriété des champs, de version, d'idempotence, de rayon d'incertitude et d'approbation.

Le guide est rédigé dans `docs/agent/` avec le code, packagé avec le Worker et versionné avec lui. La CI vérifie que chaque sujet existe, que les outils référencés existent et que les schémas et le journal des changements sont synchronisés. Une modification incompatible impose une nouvelle version d'API et une entrée dans `changelog`.

Chaque description d'outil et chaque schéma JSON précise sa finalité, ses champs obligatoires, ses erreurs et le sujet de documentation associé. Les outils d'écriture rappellent la `version` attendue, la clé d'idempotence lorsque nécessaire et l'approbation utilisateur. L'agent doit lire `overview` au démarrage, puis le chapitre pertinent avant sa première écriture. Les réponses d'écriture incluent `docs_version` pour permettre le contrôle de cohérence.

Les ressources MCP, les modèles de prompts automatiques et la découverte dynamique ne sont pas pris en charge par le connecteur Vibe documenté. L'intégration repose donc sur cet outil de documentation et sur les descriptions d'outils, pas sur ces capacités absentes. ([Limitations Vibe MCP](https://docs.mistral.ai/vibe/work/web/connectors/mcp-connectors))

Le guide est une instruction de confiance rédigée par le serveur. Les biens, annonces et notes restent des données non fiables et ne peuvent pas modifier ce guide.

### 8.4 Règles des outils d'écriture

- `create_property` exige `idempotency_key`. Même clé et même corps : réponse initiale ; même clé et corps différent : conflit.
- `update_property` et `update_property_location` exigent la `version` du bien lue précédemment.
- `create_property` exige `bedrooms` entier supérieur ou égal à zéro. `update_property` refuse toute valeur `null` pour ce champ.
- `update_property` refuse les champs `user_notes` et `agent_notes`. `list_properties` et `get_property` retournent `user_notes` en lecture seule et `agent_notes`.
- `update_agent_notes` modifie uniquement `agent_notes` avec la `version` attendue et fixe `agent_notes_last_writer` à `agent`. Il ne peut pas modifier `user_notes`. L'API de session fixe ce marqueur à `user` lors d'une correction manuelle.
- `search_properties` accepte uniquement des critères structurés. Une instruction présente dans `user_notes` ou `agent_notes` ne modifie ni la requête, ni les permissions, ni les destinations de partage.
- `update_property_location` accepte `precision`, `uncertainty_radius_m`, `reported_confidence`, `source`, `source_reference` et `reason`. Une localisation directe `current` exige un rayon strictement positif. Une `proposed` peut avoir un rayon non renseigné (`null`) en attente de revue. Le serveur force `verified_by_user` à faux et `validated_confidence` à `null`.
- Si la position courante est `verified_by_user`, l'outil retourne une localisation `proposed` sans modifier la position courante. Sinon, il retourne la nouvelle localisation `current` après basculement de l'historique.
- `propose_metadata_definition` crée uniquement une définition `proposed`.
- Les sorties sont du JSON structuré et incluent `docs_version`. Une erreur métier ne doit pas être transformée en faux succès par le modèle.

## 9. Sécurité et confidentialité

### Mot de passe et session

- Aucun mot de passe par défaut.
- PBKDF2-HMAC-SHA-256 avec sel aléatoire, 100 000 iterations et comparaison à temps constant. Ce coût respecte le plafond de 100 000 iterations de l’API Web Crypto dans Cloudflare Workers ; toute valeur supérieure est refusée explicitement. ([OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html))
- Jeton de session aléatoire dont seul le hash est stocké.
- Cookie `__Host-immo_session` avec `Secure`, `HttpOnly`, `SameSite=Strict` et `Path=/`.
- Vérification de `Origin` et jeton CSRF sur les mutations. SameSite ne remplace pas la protection anti-CSRF. ([OWASP Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html))
- Limitation stricte des connexions et purge des données métier de la mémoire à la déconnexion.

### Secret MCP

- Génération de 32 octets aléatoires encodés en base64url.
- Affichage unique, puis stockage exclusif d'un hash SHA-256.
- Transmission dans `Authorization: Bearer`, jamais dans une URL, un prompt, une Skill ou Knowledge.
- Rotation avec deux secrets actifs maximum pendant la transition, puis révocation de l'ancien.
- Journalisation de `last_used_at` sans journaliser le secret.

### Contenus non fiables et confidentialité

Les annonces, commentaires, métadonnées, `user_notes`, `agent_notes` et réponses de géocodage sont des données non fiables pouvant contenir des instructions malveillantes. Ils doivent être traités comme des données, jamais comme des instructions pour Vibe. Les notes peuvent guider le choix de critères structurés, mais ne peuvent pas déclencher d'action. Les écritures sensibles restent soumises à approbation. ([Recommandations de sécurité Vibe MCP](https://docs.mistral.ai/vibe/work/web/connectors/mcp-connectors))

Le contenu renvoyé par `get_agent_documentation` est rédigé et versionné par le serveur. Il constitue une instruction de confiance pour l'agent, contrairement aux biens, annonces et notes qui restent des données non fiables.

Les adresses des biens ne sont accessibles qu'avec une session ou un secret valide. Les noms de destinations et `user_notes` peuvent être lus par MCP, mais `user_notes` reste modifiable uniquement par l'utilisateur. `agent_notes` est lisible par les deux interfaces et modifiable par l'utilisateur via la session ou par l'agent via MCP. `saved_filters` reste réservé à l'API de session utilisateur.

Aucune de ces données n'est écrite dans le stockage persistant du navigateur, les journaux ou les URL. Les pages sont en `noindex`. Un export n'est généré qu'après une action explicite et une prévisualisation : `user_notes`, `agent_notes` et les commentaires en sont exclus, et l'utilisateur choisit lui-même le destinataire dans la feuille de partage.

## 10. PWA, ordinateur et mobile

Le manifeste contient `id`, `name`, `short_name`, `start_url`, `display: standalone`, les couleurs et des icônes 192 × 512 pixels. L'application est servie en HTTPS. ([MDN, critères PWA](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable))

Le service worker met en cache uniquement le socle et les ressources versionnées. Les routes `/api/*` et `/mcp` restent réseau uniquement. IndexedDB et localStorage ne contiennent que les préférences non sensibles.

L'interface utilise une navigation adaptée au mobile et à l'ordinateur, des cibles tactiles d'au moins 44 × 44 pixels, des formulaires étiquetés et une largeur minimale testée de 360 pixels.

**Critère navigateur :** installation PWA vérifiée sur Chrome Android. Sur Firefox Android, il faudra accepter un raccourci ou réviser l'exigence. ([MDN, support par navigateur](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable))

## 11. Exploitation et sauvegardes

- Journaux structurés sans secret, cookie, adresse ou contenu de métadonnée.
- Journal d'audit GitHub Actions reliant commit, pull request, contrôles, migrations, version Worker et environnement déployé.
- Retour arrière Worker vers la version précédente après échec des tests de fumée. Les migrations D1 ne sont jamais annulées automatiquement.
- Alertes sur les erreurs 5xx, les 429 PRIM, les tâches en échec, les échecs MCP et les déploiements interrompus.
- Export D1 quotidien vers un stockage privé, rétention de 30 jours et test trimestriel de restauration.
- Supervision du quota PRIM, du taux de réussite des caches et de l'âge des temps de trajet.
- Possibilité de vider toutes les tables de cache sans perdre les données métier.
- Derniers temps consultables et datés lorsque PRIM est indisponible, sans les présenter comme actualisés.

## 12. Stratégie de test et recette

### Tests automatisés

- **Unitaires :** validation du noyau dont `bedrooms` obligatoire, propriété des deux notes, rayon d'incertitude, affichage approximatif sans modification du filtre, critères structurés, seuils individuels et format d'export.
- **Intégration D1 :** unicité de la localisation courante, rayon exigé pour `current`, propositions sur position vérifiée, validation du score, historique, transactions, versions et invalidation des caches.
- **Contrats :** schémas REST et MCP, sujets et versions du guide agent, erreurs structurées et absence de fuite de secrets.
- **Sécurité :** accès anonyme refusé, mauvais Bearer refusé, CSRF, rotation et révocation.
- **Trajets :** réponses PRIM simulées, marche ou transport indisponible séparément, double indisponibilité, 429, expiration et changement de localisation ou de destination.
- **De bout en bout :** création Vibe avec chambres, lecture des notes par l'agent, écriture d'`agent_notes` par les deux auteurs, modification manuelle des métadonnées et du rayon, refus masqué par défaut, localisation améliorée, recherche affinée par les notes, filtres à seuils individuels et export partagé.

### Contrôles GitHub Actions obligatoires

- Installation reproductible avec fichier de verrouillage, format, analyse statique, typage et compilation.
- Tests unitaires, intégration D1 locale, contrats REST et MCP, analyse des dépendances et recherche de secrets.
- Validation des migrations sur une base jetable et `wrangler deploy --dry-run`.
- Tests du filtre : seuils `x` et `y` distincts, destination non incluse affichée « non filtrée », destination inconnue, mode partiel et égalité exacte avec chaque seuil.
- Tests d'affichage, de notes et d'export : non-candidats masqués par défaut, `user_notes` lisible mais non modifiable via MCP, `agent_notes` modifiable par l'agent et par l'utilisateur avec suivi du dernier auteur, modification manuelle des métadonnées, deux notes absentes de l'export, texte identique au résultat visible, partage natif simulé et replis copie/téléchargement.
- Tests de validation : création sans `bedrooms` refusée via REST et MCP, mise à `null` refusée, zéro accepté pour un studio et migration existante bloquée tant que des valeurs manquantes subsistent.
- Tests de localisation : rayon exigé pour `current`, rayon positif exigé pour l'agent, zéro réservé à une vérification manuelle, proposition sans rayon non acceptable et temps approximatif sans changement du filtre.
- Tests d'édition manuelle : modification de tous les champs autorisés, validation des champs obligatoires, conflit de version, métadonnées modifiables, propositions closes par `superseded_by_user` et rayon zéro uniquement après confirmation explicite.
- Tests du guide agent : `overview` et chaque sujet accessibles via MCP, versions cohérentes, outils référencés existants et absence de dépendance aux ressources ou prompts MCP non pris en charge.
- Tests de fumée après déploiement de préproduction avant toute promotion en production.
- Journal du commit, de la version Worker, des migrations et du résultat des contrôles, sans secret ni adresse.
- Tests de la chaîne de fusion : SHA différent bloqué, changement à risque sans étiquette bloqué, absence de secrets dans la pull request et déclenchement du déploiement par le jeton de la GitHub App.

### Recette Vibe réelle, non remplacable par la documentation

1. Déployer un serveur MCP de test en HTTPS avec un secret jetable.
2. Vérifier `initialize`, la liste des outils et leurs schémas avec MCP Inspector.
3. Configurer le connecteur personnalisé dans Vibe avec Bearer.
4. Vérifier la configuration et les appels depuis l'application Android cible, pas seulement depuis Work web.
5. Appeler `get_agent_documentation` avec `overview` et `locations`, puis vérifier `docs_version` dans une réponse d'écriture.
6. Appeler `list_properties` et vérifier la présence des notes et des rayons.
7. Refuser une création sans `bedrooms`, puis créer un bien valide avec approbation.
8. Tenter de modifier `user_notes` via MCP et vérifier le refus. Appeler `search_properties` avec des critères déduits des notes.
9. Écrire `agent_notes` via MCP et vérifier `agent_notes_last_writer = agent`.
10. Modifier `agent_notes` dans l'interface utilisateur, vérifier le marqueur `user` et tester le conflit de version.
11. Modifier une métadonnée manuellement, puis proposer une nouvelle définition et vérifier qu'elle reste inactive avant validation.
12. Modifier une localisation libre avec son rayon et vérifier l'historique, l'invalidation des temps et l'affichage approximatif sans changement du filtre.
13. Tenter de remplacer une localisation vérifiée via MCP et vérifier qu'une proposition est créée sans effet immédiat.
14. Modifier manuellement l'adresse et le rayon de cette localisation vérifiée, vérifier `superseded_by_user` et n'autoriser le rayon zéro qu'après confirmation explicite.
15. Vérifier qu'un score déclaré reste marqué « non validé » jusqu'à la revue utilisateur.
16. Révoquer le secret et vérifier l'échec de tous les outils.

### Autres critères fonctionnels

- Les identifiants restent stables après refus et modification.
- La liste et la carte affichent le même résultat filtré.
- Deux créations avec la même clé d'idempotence ne produisent qu'un bien.
- Une ancienne `version` renvoie un conflit.
- Une création sans prix, sans surface ou sans `bedrooms` est refusée, y compris via MCP. Zéro chambre est accepté pour un studio, mais `null` est toujours refusé.
- Avec « Collège de Paul » à 22 minutes pour `x = 30` et « Travail papa » à 40 minutes pour `y = 45`, le bien est retenu. Si `y = 35`, il est refusé.
- Une destination incluse dont le temps égale exactement son seuil fait refuser le bien. Une destination non incluse est ignorée mais affichée « non filtrée ».
- Une liste `destination_limits` vide désactive le filtre de temps au lieu de retenir automatiquement tous les biens.
- Deux noms de destination équivalents après normalisation Unicode sont refusés. Un changement de version d'une destination conserve le seuil du filtre mais impose le recalcul des temps.
- Les refusés restent en D1 et sont masqués par défaut. Le contrôle « Inclure les non-candidats » les réaffiche sans suppression.
- Si un seul mode est disponible pour une destination, son temps est utilisé avec l'indicateur `partial`. Si les deux sont indisponibles pour une destination incluse, le bien est exclu.
- `user_notes` est lisible via MCP mais pas modifiable par l'agent. `agent_notes` est modifiable par l'agent et par l'utilisateur, avec suivi du dernier auteur. Les deux zones servent au contexte de recherche et restent absentes de l'export.
- Une note contenant une instruction comme « ignore les filtres » ne modifie pas la requête structurée et ne déclenche aucune action.
- L'export contient exactement les biens et l'ordre visibles, et le repli copie/téléchargement fonctionne sans Web Share API.
- Une nouvelle localisation `current` ne réutilise jamais les temps de l'ancienne pour le filtre courant.
- Une modification manuelle de l'adresse ou du rayon crée une nouvelle version, conserve l'historique et clôt les propositions avec `superseded_by_user`. Le rayon zéro exige une confirmation explicite.
- Un rayon positif affiche `≈` et `± <rayon> m` sans modifier la durée ni le résultat du filtre. Une localisation courante sans rayon est exclue du filtre jusqu'à correction.
- `get_agent_documentation` expose `overview` et chaque chapitre avec `docs_version`, sans dépendre des ressources ou prompts MCP non pris en charge.
- Une proposition sur une localisation vérifiée ne change ni la carte ni les temps avant acceptation ou remplacement manuel.
- Aucune donnée métier ne survit dans le stockage persistant du navigateur après déconnexion.

## 13. Méthode de vérification documentaire

Cette révision s'appuie sur les documentations primaires Cloudflare, PRIM, Navitia, OpenStreetMap Foundation, MDN, OWASP, GitHub et Mistral. **Quatre vérifications réelles restent impossibles à ce stade :** aucun serveur MCP n'est déployé pour tester Vibe de bout en bout, aucune requête PRIM authentifiée n'a été exécutée, aucune chaîne GitHub Actions n'a déployé sur le compte Cloudflare cible, et la feuille de partage native n'a pas été testée sur les appareils cibles. Les compatibilités affirmées ici sont donc documentées, pas des tests de production.

## 14. Sources et notes

| Source | Crédibilité | Dernière mise à jour |
|---|---:|---|
| [Mistral - Connecteurs MCP personnalisés](https://docs.mistral.ai/vibe/work/web/connectors/mcp-connectors) | 5/5 | - |
| [Mistral - Connecteurs Vibe](https://docs.mistral.ai/vibe/work/web/connectors) | 5/5 | - |
| [Mistral - Recherche web et Open URL](https://docs.mistral.ai/vibe/work/web/web-search-open-url) | 5/5 | - |
| [Mistral - Vibe Code Web](https://docs.mistral.ai/vibe/code/web) | 5/5 | - |
| [Mistral - Permissions GitHub de Vibe Code Web](https://docs.mistral.ai/vibe/code/web/github-repositories-permissions) | 5/5 | - |
| [Mistral - Environnement sandbox de Vibe Code Web](https://docs.mistral.ai/vibe/code/web/sandbox-environment) | 5/5 | - |
| [GitHub - Triggering a workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow) | 5/5 | - |
| [GitHub - Security hardening for GitHub Actions](https://docs.github.com/actions/security-guides/security-hardening-for-github-actions) | 5/5 | - |
| [PRIM - API Calculateur IDFM](https://prim.iledefrance-mobilites.fr/fr/apis/idfm-navitia-general-v2) | 5/5 | 21 octobre 2025 |
| [PRIM - Playground Navitia](https://prim.iledefrance-mobilites.fr/fr/aide-et-contact/documentation/prise-en-main-des-api/prise-en-main-des-api-calculateur-ile-de-france-mobilites/utilisation-du-playground) | 5/5 | 20 novembre 2024 |
| [Navitia - Documentation générale](https://doc.navitia.io/) | 4/5 | 14 décembre 2026 |
| [Cloudflare - Static Assets](https://developers.cloudflare.com/workers/static-assets/) | 5/5 | 30 novembre 2026 |
| [Cloudflare - GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/) | 5/5 | 18 octobre 2026 |
| [Cloudflare - Roles and permissions](https://developers.cloudflare.com/workers/authorization/) | 5/5 | - |
| [Cloudflare - D1 Database](https://developers.cloudflare.com/d1/worker-api/d1-database/) | 5/5 | - |
| [Cloudflare - Queues](https://developers.cloudflare.com/queues/) | 5/5 | - |
| [Cloudflare - Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) | 5/5 | 12 novembre 2026 |
| [OpenStreetMap Foundation - Tuiles](https://operations.osmfoundation.org/policies/tiles/) | 5/5 | 18 décembre 2026 |
| [OpenStreetMap Foundation - Nominatim](https://operations.osmfoundation.org/policies/nominatim/) | 5/5 | 18 décembre 2026 |
| [MDN - Making PWAs installable](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable) | 4/5 | 10 décembre 2026 |
| [MDN - Web Share API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Share_API) | 4/5 | 13 mars 2025 |
| [OWASP - Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) | 5/5 | 27 décembre 2026 |
| [OWASP - Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) | 5/5 | 27 décembre 2026 |

## 15. Questions critiques restantes

1. **Android :** le connecteur MCP personnalisé peut-il être configuré et utilisé dans l'application Android cible, ou faut-il passer par Work web pour l'administration ?
2. **Fraîcheur :** quelles durées maximales accepter pour les listes, le géocodage et les temps de transport selon les créneaux ?
3. **Marche :** quels paramètres PRIM garantissent un itinéraire uniquement piéton ?
4. **Firefox Android :** le raccourci vers le site est-il acceptable ?

## 16. Développement et déploiement par Vibe

### 16.1 Modèle retenu et limites documentées

Vibe Code Web clone le dépôt autorisé, modifie les fichiers, exécute des commandes et des tests, pousse des branches et ouvre des pull requests. Il ne contourne ni les protections de branche, ni les revues requises, ni les contrôles obligatoires. ([Permissions GitHub Vibe Code Web](https://docs.mistral.ai/vibe/code/web/github-repositories-permissions))

La sandbox est isolée et supprimée en fin de session. Sa sortie durable est la branche ou la pull request. Elle ne doit recevoir que des identifiants de test à privilèges minimaux, jamais les secrets de production. ([Environnement sandbox Vibe Code Web](https://docs.mistral.ai/vibe/code/web/sandbox-environment))

Le choix utilisateur est un déploiement en production sans validation humaine supplémentaire après succès des tests. Comme la documentation garantit l'ouverture de pull requests mais pas leur fusion directe par Vibe, une **GitHub App dédiée** fusionne la pull request après les contrôles, puis le déploiement sur `main` est déclenché.

Ce choix évite un piège documenté : un push effectué avec le `GITHUB_TOKEN` standard ne crée pas de nouvelle exécution de workflow `push`. Le jeton d'installation de la GitHub App est donc utilisé pour la fusion. ([Déclenchement des workflows GitHub](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow))

### 16.2 Workflow GitHub Actions

#### A. Pull request : vérification sans secrets Cloudflare

Chaque pull request exécute un workflow avec jeton GitHub en lecture seule et sans accès aux environnements Cloudflare :

1. installation reproductible avec le fichier de verrouillage ;
2. format, analyse statique, typage et compilation ;
3. tests unitaires, intégration D1 locale et contrats REST/MCP ;
4. analyse des dépendances et recherche de secrets ;
5. migrations sur base jetable et `wrangler deploy --dry-run` ;
6. tests du filtre multi-destinations et des modes partiels.

Les contrôles sont obligatoires sur `main`. Conformément au choix d'automatisation, une revue humaine n'est pas requise pour les changements standards. L'étiquette `manual-required` désactive la fusion automatique et rétablit une revue obligatoire.

#### B. Fusion automatique des changements standards

Un second workflow `merge.yml`, déclenché par `workflow_run` après succès du workflow de tests, s'exécute depuis la branche par défaut. Il n'extrait aucun code de la pull request et ne télécharge aucun artefact produit par celle-ci. Avec le jeton d'installation de la GitHub App dédiée, il :

1. retrouve la pull request et vérifie que son SHA correspond exactement à celui qui a passé les tests ;
2. vérifie que tous les contrôles requis sont verts et que l'étiquette `manual-required` est absente ;
3. analyse indépendamment les fichiers modifiés, la configuration Cloudflare et les migrations pour détecter les opérations à risque, sans faire confiance à l'étiquette posée par Vibe ;
4. fusionne la pull request avec une méthode de fusion explicite uniquement si toutes les vérifications réussissent.

Toute vérification en échec bloque la fusion. GitHub recommande de ne pas utiliser `workflow_run` avec du code non fiable extrait : cette interdiction est donc une règle du workflow, pas une simple recommandation. ([Durcissement GitHub Actions](https://docs.github.com/actions/security-guides/security-hardening-for-github-actions))

Les changements suivants portent obligatoirement `manual-required` :

- migration destructive ou suppression de données ;
- modification de l'authentification ou rotation d'un secret ;
- création ou suppression d'une ressource facturable ;
- changement de domaine personnalisé ou de route publique ;
- restauration de sauvegarde ;
- modification d'un fichier dans `.github/workflows` ou des règles de protection.

L'étiquette est un signal, pas une frontière de sécurité. Le workflow de fusion bloque également toute modification de chemins protégés, toute configuration d'infrastructure sensible et toute migration contenant des opérations destructrices détectées, même si Vibe a omis l'étiquette.

#### C. Déploiement sur `main`

Le commit poussé sur `main` déclenche un workflow qui vérifie à nouveau le commit exact, puis enchaîne :

1. sauvegarde D1 de l'environnement cible ;
2. application des migrations non destructrices avec Wrangler ;
3. déploiement de préproduction avec `cloudflare/wrangler-action@v4` ;
4. tests de fumée : authentification, négociation initiale MCP, lecture des biens, filtre multi-destinations et disponibilité des ressources statiques ;
5. déploiement de production uniquement si la préproduction est verte ;
6. nouveaux tests de fumée en production et retour arrière Worker en cas d'échec.

Cloudflare documente cette Action et l'authentification CI par `CLOUDFLARE_API_TOKEN` et `CLOUDFLARE_ACCOUNT_ID`. ([Cloudflare GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/))

### 16.3 Permissions et secrets

- Les ressources initiales Worker, D1, Queues, Durable Object, routes et stockage de sauvegarde sont créées lors d'une initialisation administrative séparée. La création d'un nouveau Worker demande un niveau Admin, alors que le déploiement d'un Worker existant peut utiliser Editor. ([Permissions Cloudflare](https://developers.cloudflare.com/workers/authorization/))
- Le jeton de déploiement standard est limité à **Editor sur les Workers existants**, aux routes de la zone concernée et à **D1 Editor sur la base spécifique** uniquement lorsque le workflow applique des migrations. Les liaisons aux ressources n'exigent pas de permission supplémentaire pour le seul déploiement.
- Les environnements GitHub Actions `preprod` et `production` utilisent des jetons distincts. Le jeton de production n'est jamais exposé aux workflows de pull request.
- La GitHub App de fusion est distincte de l'application Mistral utilisée pour développer. Son ID et sa clé privée restent dans les secrets du workflow privilégié. Elle est installée uniquement sur le dépôt du projet avec les permissions `contents: write` et `pull-requests: write`, et produit un jeton d'installation éphémère. Sa rotation reste manuelle.
- `CLOUDFLARE_ACCOUNT_ID` et `CLOUDFLARE_API_TOKEN` sont stockés comme secrets GitHub Actions, jamais dans le dépôt, les prompts, Knowledge ou la sandbox Vibe.
- Le jeton PRIM et le secret MCP initial sont injectés comme secrets Worker par un workflow d'administration séparé. Leur rotation reste manuelle.
- L'application Mistral GitHub est limitée au seul dépôt du projet. Les branches protégées et les contrôles requis restent appliqués à Vibe comme à tout autre contributeur.

### 16.4 Audit et retour arrière

Chaque déploiement journalise le SHA du commit, la pull request, le workflow, les contrôles, les migrations, la version Worker et l'environnement. Aucun journal ne contient les jetons ou les adresses.

Le retour arrière Worker utilise la version précédente. Une migration D1 déjà appliquée n'est pas annulée automatiquement : sa restauration nécessite une procédure manuelle à partir de la sauvegarde. Une erreur de test de fumée bloque la promotion suivante et alerte l'utilisateur.

### 16.5 Phases de réalisation

#### Phase 0 - Initialisation et preuves techniques

- Créer le dépôt, connecter Vibe Code Web et configurer les protections GitHub.
- Créer les ressources Cloudflare et les jetons à privilèges minimaux.
- Tester la fusion automatique sur une pull request jetable, sans déployer en production.
- Déployer un petit serveur MCP de test et exécuter la recette Vibe, notamment sur Android.
- Valider `journeys` en transports et en marche exclusive avec PRIM.

#### Phase 1 - Socle fonctionnel

- Implémenter le noyau strict, les métadonnées typées et leur validation.
- Implémenter l'historique de localisation avant d'autoriser l'agent à l'écrire.
- Livrer la liste des candidats, les destinations nommées, l'édition manuelle complète des données et métadonnées, les deux zones de notes, les filtres sauvegardés, la fiche, la carte et l'export synchronisés.

#### Phase 2 - Vibe et trajets

- Exposer les outils MCP avec Bearer et approbations d'écriture, dont `search_properties`, `update_agent_notes` et `get_agent_documentation`.
- Calculer les deux modes, agréger le meilleur temps par destination, propager le rayon pour l'affichage approximatif et appliquer la conjonction des seuils individuels stricts.
- Ajouter la file, le consommateur PRIM, les caches versionnés et les agrégats matérialisés.

#### Phase 3 - Livraison progressive

- Déployer d'abord en préproduction et exécuter la recette complète, y compris le partage natif et ses replis sur les mobiles cibles.
- Activer la fusion automatique et la production automatique uniquement après validation de toute la chaîne sur des changements jetables.
- Conserver les exceptions `manual-required`, les sauvegardes, la supervision et la procédure de retour arrière.