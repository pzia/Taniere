# Erreurs et concurrence

Les erreurs métier sont structurées et ne doivent pas être présentées comme un succès. `validation_error` indique un corps ou une valeur invalide ; `not_found` une ressource absente ; `unauthorized` un secret absent, révoqué ou invalide.

`version_conflict` signifie que le bien a changé depuis la lecture. Relire `get_property`, analyser la nouvelle version et demander confirmation avant une nouvelle écriture. Ne pas boucler sur une clé d’idempotence en conflit.

Une indisponibilité PRIM ou un temps manquant ne doit jamais être converti en zéro. Conserver le dernier temps daté comme information historique, sans le présenter comme actualisé.

Les erreurs PRIM distinguent `prim_authentication`, `prim_quota`, `prim_filtering`, `prim_unavailable`, `prim_error` et `prim_invalid_response`. Leurs détails contiennent un diagnostic assaini : statut amont, URL nettoyée, identifiants `cf-ray`/`navitia-request-id` et compteurs de quota, sans clé, cookie ni en-tête d’autorisation. `prim_filtering` est une suspicion à faire confirmer, pas une preuve de blocage. Consulter [la procédure de diagnostic](../prim-diagnostics.md) avant de transmettre des éléments au support.
