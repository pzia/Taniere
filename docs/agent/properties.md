# Biens, annonces et métadonnées

`address_label`, `price_eur` et `surface_m2` sont obligatoires dans le noyau arbitré. `bedrooms_status` vaut `confirmed`, `approximate`, `disputed` ou `unknown`. `unknown` impose `bedrooms = null` ; `confirmed` et `approximate` exigent un compte ; `disputed` peut rester à `null` pendant l’arbitrage. Zéro représente uniquement un vrai studio, jamais une valeur inconnue. `service_rooms` et `convertible_rooms` sont des compteurs distincts. `living_room_m2` est dans le noyau et accepte des filtres d’intervalle.

Les identifiants UUID et numériques sont immuables. `create_property` exige une `idempotency_key` stable. Même clé et même corps : retourner la réponse initiale. Même clé et corps différent : signaler le conflit. `update_property` exige la version lue et refuse `user_notes` et `agent_notes`.

`add_listing_observation` conserve une valeur datée et sourcée liée à une URL, y compris lorsqu’elle contredit le noyau ou une autre annonce. Ne jamais écraser ces observations pour résoudre un conflit. Les URL portent aussi `last_verified_at`, `link_status` et `availability`, renseignés manuellement par l’utilisateur ; aucun scraping automatique n’est autorisé.

`propose_property_merge` crée une proposition de doublon avec les versions des deux fiches et un motif. Seule la revue utilisateur peut l’accepter. L’acceptation rattache la source sans supprimer ses données et la masque des candidats par défaut.

Une métadonnée ne reçoit une valeur que si sa définition est `active`. `set_property_metadata` exige `source = "agent"`, la version lue et une valeur compatible avec le type. `propose_metadata_definition` crée toujours une définition `proposed` soumise à validation utilisateur. Respecter le type, l’unité et les valeurs d’énumération. `storage.cellar` et `bathroom.type` sont des métadonnées typées actives.

## Catalogue d’actions métiers

`list_business_actions` lit le catalogue D1 à chaque appel : une action activée dans `Configuration > Actions métiers` est donc visible sans nouveau déploiement. Chaque action possède une clé stable, une cible `property` ou `global`, un schéma JSON de paramètres, une version et un état actif/inactif. Le schéma accepte un sous-ensemble strict d’objets, scalaires et tableaux ; les clés inconnues, le code, les URLs d’exécution, les secrets et les permissions sont refusés.

`propose_business_action` exige `action_key`, `action_version`, `parameters`, `justification`, `idempotency_key`, ainsi que les preuves et versions de cibles applicables. Une cible `property` exige exactement une entrée `target_versions` ; une action `global` n’en accepte aucune. Les paramètres sont validés contre la version lue. Même clé d’idempotence et même corps : retourner la proposition initiale ; corps différent : signaler le conflit.

L’agent ne peut ni administrer le catalogue, ni approuver, ni exécuter. `list_business_action_proposals` est en lecture seule. Dans l’application, l’utilisateur peut modifier ou refuser une proposition, puis l’accepter ; l’état `accepted` est enregistré avant un clic séparé `Exécuter`. Les états tracés sont `proposed`, `accepted`, `rejected`, `integration_required`, `executed` et `failed`, avec auteur, horodatage et audit. Une action sans exécuteur allowlisté reste une intention `integration_required` et ne produit jamais un faux succès. Un identifiant d’exécuteur futur peut être déclaré avec une syntaxe stable, mais il reste `integration_required` tant qu’il n’est pas allowlisté. Seul `property.add_comment` est actuellement exécutable, uniquement pour une cible `property` et après nouvelle vérification des versions.
