# Erreurs et concurrence

Les erreurs métier sont structurées et ne doivent pas être présentées comme un succès. `validation_error` indique un corps ou une valeur invalide ; `not_found` une ressource absente ; `unauthorized` un secret absent, révoqué ou invalide.

`version_conflict` signifie que le bien a changé depuis la lecture. Relire `get_property`, analyser la nouvelle version et demander confirmation avant une nouvelle écriture. Ne pas boucler sur une clé d’idempotence en conflit.

Une indisponibilité de mobilité ou un temps manquant ne doit jamais être converti en zéro. Conserver le dernier temps daté comme information historique, sans le présenter comme actualisé. Pour `propose_address_enrichment`, fournir des coordonnées ou résoudre un candidat BAN après revue ; une preuve étrangère produit `validation_error` avant tout appel amont et un conflit de version ne laisse aucune localisation ou liaison orpheline.

Les erreurs BAN/Géoplateforme/MOTIS distinguent `authentication`, `rate_limit`, `timeout`, `unavailable`, `upstream` et `invalid_response` par préfixe de fournisseur. `ambiguous_address` exige un choix explicite, `no_route` signale l’absence d’itinéraire théorique, `motis_gtfs_expired` interdit une donnée expirée et `mobility_data_version_required` bloque toute version `unversioned`. Les réponses contenant du temps réel sont refusées. PRIM est désactivé : `prim_disabled` et `mobility_provider_invalid` ne doivent jamais être contournés par un repli.

Pour les actions métiers, `business_action_not_found`, `business_action_inactive`, `business_action_version_conflict`, `business_action_target_version_conflict` et `business_action_proposal_version_conflict` imposent de relire le catalogue, la cible ou la proposition. `business_action_integration_required` signale une intention sans exécuteur allowlisté ; `business_action_invalid_transition` refuse une approbation ou exécution hors séquence. `failed` est un résultat d’exécution explicite, jamais un succès. Une clé d’idempotence réutilisée avec un corps différent produit un conflit.
