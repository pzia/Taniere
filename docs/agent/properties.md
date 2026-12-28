# Biens, annonces et métadonnées

`address_label`, `price_eur` et `surface_m2` sont obligatoires dans le noyau arbitré. `bedrooms_status` vaut `confirmed`, `approximate`, `disputed` ou `unknown`. `unknown` impose `bedrooms = null` ; `confirmed` et `approximate` exigent un compte ; `disputed` peut rester à `null` pendant l’arbitrage. Zéro représente uniquement un vrai studio, jamais une valeur inconnue. `service_rooms` et `convertible_rooms` sont des compteurs distincts. `living_room_m2` est dans le noyau et accepte des filtres d’intervalle.

Les identifiants UUID et numériques sont immuables. `create_property` exige une `idempotency_key` stable. Même clé et même corps : retourner la réponse initiale. Même clé et corps différent : signaler le conflit. `update_property` exige la version lue et refuse `user_notes` et `agent_notes`.

`add_listing_observation` conserve une valeur datée et sourcée liée à une URL, y compris lorsqu’elle contredit le noyau ou une autre annonce. Ne jamais écraser ces observations pour résoudre un conflit. Les URL portent aussi `last_verified_at`, `link_status` et `availability`, renseignés manuellement par l’utilisateur ; aucun scraping automatique n’est autorisé.

`propose_property_merge` crée une proposition de doublon avec les versions des deux fiches et un motif. Seule la revue utilisateur peut l’accepter. L’acceptation rattache la source sans supprimer ses données et la masque des candidats par défaut.

Une métadonnée ne reçoit une valeur que si sa définition est `active`. `set_property_metadata` exige `source = "agent"`, la version lue et une valeur compatible avec le type. `propose_metadata_definition` crée toujours une définition `proposed` soumise à validation utilisateur. Respecter le type, l’unité et les valeurs d’énumération. `storage.cellar` et `bathroom.type` sont des métadonnées typées actives.
