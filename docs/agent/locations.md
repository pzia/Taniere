# Localisations et trajets

Chercher d’abord avec `search_address`. Fournir ensuite les coordonnées du point central, `uncertainty_radius_m`, la précision, la source, une référence et un motif.

Pour remplacer directement une position courante, l’agent exige un rayon strictement positif et la `version` du bien. Un rayon `null` crée une proposition. Si la position courante est `verified_by_user`, l’outil crée seulement une proposition sans changer la carte ni les temps.

L’agent ne définit jamais `verified_by_user` ni `validated_confidence`. Le rayon positif affiche une approximation mais ne modifie ni durée ni seuil. Une nouvelle position courante invalide les temps de l’ancienne version. Le rayon zéro est réservé à une vérification manuelle utilisateur.
