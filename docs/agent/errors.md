# Erreurs et concurrence

Les erreurs métier sont structurées et ne doivent pas être présentées comme un succès. `validation_error` indique un corps ou une valeur invalide ; `not_found` une ressource absente ; `unauthorized` un secret absent, révoqué ou invalide.

`version_conflict` signifie que le bien a changé depuis la lecture. Relire `get_property`, analyser la nouvelle version et demander confirmation avant une nouvelle écriture. Ne pas boucler sur une clé d’idempotence en conflit.

Une indisponibilité PRIM ou un temps manquant ne doit jamais être converti en zéro. Conserver le dernier temps daté comme information historique, sans le présenter comme actualisé.
