# Diagnostic PRIM assaini — archive historique

PRIM est désactivé depuis API/docs 1.3.0. Cette procédure est conservée uniquement pour analyser d’anciens journaux ; elle ne doit pas être utilisée pour réactiver le fournisseur ou contourner `prim_disabled`.

Cette procédure compare une requête PRIM effectuée par le Worker avec une requête réussie depuis le poste. Elle ne contourne aucun filtrage et ne demande aucun secret dans un ticket, une conversation ou le dépôt.

## Recueillir un seul événement

1. Dans l’environnement concerné, ouvrir `Configuration > Clé PRIM` et ressaisir la clé attendue. Le diagnostic indique `credential_source: encrypted_credentials` lorsqu’elle vient du coffre D1, ou `environment` lorsqu’elle vient d’une variable d’environnement. Il ne contient ni la clé ni une empreinte permettant de la comparer.
2. Déployer depuis le poste avec `npm run update:deploy`, puis effectuer une seule recherche d’adresse nouvelle dans l’UI ou avec `search_address`. Une réponse en cache ne produit pas d’appel amont.
3. Dans les journaux Cloudflare du Worker, rechercher l’événement `PRIM diagnostic` correspondant à l’horodatage. Les succès normaux ne sont pas journalisés ; chaque échec amont ou réponse JSON invalide produit un événement structuré.
4. Comparer avec la requête `curl` réussie du poste : méthode `GET`, chemin et paramètres non sensibles de l’URL, nom d’en-tête `apikey`, statut, type de contenu et horodatage. Ne comparer jamais les valeurs de clés, cookies ou en-têtes d’autorisation.

L’URL est nettoyée des identifiants utilisateur/mot de passe, du fragment et des paramètres dont le nom évoque une clé, un token, un secret, un mot de passe, un cookie ou une autorisation. Les paramètres de recherche restent visibles pour permettre la comparaison ; les journaux peuvent donc contenir une adresse et doivent rester dans un stockage opérationnel privé.

## Champs conservés

- `timestamp`, `environment`, `method`, `url`, `authentication_header`, `credential_present` et `credential_source` ;
- `status`, `content_type`, `category` et `body_truncated` ;
- uniquement `cf-ray`, `cf-mitigated`, `navitia-request-id` et les compteurs `x-ratelimit-*` dans `headers` ;
- un extrait du corps amont limité à 2 048 octets lus et 500 caractères retournés, avec masquage des affectations sensibles et des jetons Bearer.

Un `cf-ray` présent sur une requête réussie ne prouve pas un blocage. `cf-mitigated`, une page HTML Cloudflare ou un corps de challenge orientent vers `filtering`, sans affirmer la cause tant que le support PRIM ne l’a pas confirmée.

## Erreurs structurées

| Code                    | Catégorie        | Signification                                                                                       |
| ----------------------- | ---------------- | --------------------------------------------------------------------------------------------------- |
| `prim_authentication`   | `authentication` | HTTP 401, ou HTTP 403 dont le corps indique explicitement un problème de clé ou d’authentification. |
| `prim_quota`            | `quota`          | HTTP 429 renvoyé par PRIM ; le quota local reste distinct avec `rate_limited`.                      |
| `prim_filtering`        | `filtering`      | Filtrage amont suspecté à partir des signaux HTTP ; à faire confirmer par le support.               |
| `prim_unavailable`      | `unavailable`    | Échec réseau ou HTTP 5xx.                                                                           |
| `prim_error`            | `upstream`       | Autre réponse HTTP en erreur, avec le statut et le diagnostic assaini.                              |
| `prim_invalid_response` | `upstream`       | Réponse HTTP réussie mais JSON invalide.                                                            |

Les détails de l’erreur reprennent le même diagnostic assaini pour l’API et MCP. Ils ne doivent pas être remplacés par une journalisation des en-têtes de requête complets.

## Transmission au support et recette restante

Si le poste réussit et que le Worker reçoit un challenge ou un Ray ID de blocage, transmettre au support PRIM l’horodatage, l’environnement, la méthode, l’URL assainie, le statut, le type de contenu, `cf-ray`, `cf-mitigated`, `navitia-request-id`, les compteurs de quota et l’extrait borné nettoyé. Ne transmettre aucun token, cookie, en-tête complet ou export D1.

Les tests automatisés prouvent la classification et la non-divulgation sur des réponses simulées. Ils ne prouvent pas la cause du 403 existant. L’issue reste à recetter avec soit un `search_address` réel réussi dans l’environnement concerné, soit les éléments horodatés transmis au support et sa réponse.
