# Journal des changements du guide

## docs 1.13.2 — API 1.13.2 — 2026-12-29

- Remplace `redirect: "error"` par `redirect: "manual"` dans le client DVF et refuse explicitement les redirections 301/302/303/307/308 avec `dvf_invalid_redirect`, leur statut et seulement le hostname de destination. Le flag `fetch_redirect_error` devient inutile et est retiré.
- Les erreurs `fetch` ajoutent `error_message` avec les query strings des URL supprimées et une limite de 500 caractères, pour distinguer DNS, TLS et réseau sans exposer les coordonnées de recherche. L’appel réel du catalogue réussit dans `workerd` en mode manuel sans flag.
- Cette version fiabilise la gestion des redirections et le diagnostic ; une éventuelle erreur réseau propre au Worker déployé doit encore être confirmée par la recette réelle.

## docs 1.13.1 — API 1.13.1 — 2026-12-29

- Corrige l’échec DVF avant réseau causé par `redirect: "error"` avec la date de compatibilité `2026-08-06` : le flag Cloudflare `fetch_redirect_error` est maintenant explicite dans Wrangler pour dev, preprod et production.
- Le runtime `workerd 2026-12-17` reproduit le `TypeError` sans le flag et valide sa disparition avec le flag. Les redirections restent refusées, sans changement du client DVF, du CSV, du scoring ou des contrats REST/MCP.

## docs 1.13.0 — API 1.13.0 — 2026-12-29

- Les comparables DVF utilisent désormais l’export CSV officiel TabularAPI au lieu de l’export JSON. À filtres identiques sur la requête de diagnostic par défaut, le CSV reste sous la limite de 8 Mo alors que le JSON la dépassait ; les filtres, le scoring et les contrats REST/MCP sont inchangés.
- Le parseur valide les 21 colonnes, le BOM, les CRLF, les guillemets et les virgules, conserve les identifiants à zéros et convertit les colonnes numériques. La version d’extracteur `tabular-csv-v2` invalide les anciens caches JSON sans migration D1.
- Les erreurs réseau exposent uniquement le host et `error_name`, distinctement des statuts HTTP et timeouts. Les tests restent entièrement simulés ; la recette DVF réelle après déploiement manuel demeure requise.

## docs 1.12.0 — API 1.12.0 — 2026-12-29

- Ajout de `propose_external_property_results`, 33e outil MCP statique, pour soumettre les résultats normalisés d’un agent polyvalent externe à la revue utilisateur sans collecte réseau dans Taniere.
- Le contexte impose biens de référence, sources activées, quotas, critères et seuils stricts. Les résultats conservent URL, date, valeurs brutes, scores justifiés, erreurs partielles et doublons potentiels ; les inconnus restent nuls.
- La migration additive 0012 enregistre l’action globale allowlistée dans le catalogue existant. L’utilisateur peut modifier, accepter ou refuser, puis doit cliquer séparément sur `Importer après validation`.
- L’import crée ou rattache uniquement après cette double validation, avec versions optimistes, observations datées et sourcées idempotentes et erreurs partielles explicites. Aucun doublon potentiel n’est importé et aucune fusion automatique n’est appelée.

## docs 1.11.0 — API 1.11.0 — 2026-12-29

- Ajout de `list_listing_source_domains`, 32e outil MCP statique, pour donner à un agent polyvalent externe la liste des domaines immobiliers à explorer.
- L’outil fusionne le catalogue paramétré avec les domaines des URL Taniere : `discovered` et `origin="taniere"` identifient les inconnus non vérifiés, `present_in_taniere` marque les domaines déjà connus et `include_candidates=true` ajoute les candidates. Les redirecteurs exclus restent omis.
- Aucune collecte n’est implémentée dans Taniere : pas d’appel réseau, de sitemap, d’adaptateur HTML/JSON-LD ou d’exécuteur de recherche multi-sites. Aucune URL de fiche n’est retournée par ce catalogue et aucune création ou fusion n’est déclenchée.

## docs 1.10.0 — API 1.10.0 — 2026-12-28

- Ajout de `get_property_comparables` et `recompute_property_comparables`, portant le MCP à 31 outils statiques, ainsi que des routes REST authentifiées et de l’onglet UI « Comparables ».
- Les ventes DVF géolocalisées officielles sont filtrées et scorées sur 100 avec sous-scores visibles, prix facultatif désactivé par défaut, distance de centre de parcelle et confiance globale. Les multi-lots sont dédupliqués sans additionner les valeurs répétées et les surfaces Carrez ne sont pas substituées aux surfaces réelles.
- La migration additive 0011 conserve les extraits JSON chunkés, les calculs et un verrou. Les caches clé sur les caractéristiques, le profil, les ressources et les livraisons ; une nouvelle livraison ou un nouveau millésime découvert dynamiquement renouvelle le brut au prochain recalcul et purge les anciens chunks concernés. Le recalcul MCP exige version, approbation, `force_recalc` et idempotence.
- Seuls data.gouv.fr et TabularAPI sont autorisés. Timeouts, quotas, taille, erreurs partielles et moins de trois résultats sont structurés ; la CI utilise uniquement des fixtures simulées et cite DGFiP/data.gouv.fr sous Licence Ouverte 2.0.

## docs 1.9.0 — API 1.9.0 — 2026-12-28

- Le contexte nominal `businessday_0800_fr` calcule le prochain jour ouvré français à 08:00 en `Europe/Paris`, hors jours fériés, avec calendrier et règle versionnés. Les contextes historiques ne sont pas réutilisés par le chemin nominal.
- `recompute_travel_times` et la route REST ne sont déclenchés que sur demande explicite. La lecture d’un bien ou les changements de localisation/destination ne créent plus de tâche et ne consomment pas le quota.
- La migration additive 0010 conserve `travel_jobs.requested_at`. Une estimation n’est réutilisée que si sa date demandée, son fuseau, son calendrier, sa règle et ses versions moteur/GTFS/OSM correspondent exactement ; les anciennes clés `default` et `weekday_0800` ne valident pas le nouveau contexte.

## docs 1.8.0 — API 1.8.0 — 2026-12-28

- `detect_listing_photo_urls` et `POST /api/properties/:id/photo-detections` proposent des URL candidates depuis le HTML public d’une annonce, sans modifier le bien ni les photos.
- La détection applique une blacklist réseau intégrée (loopback, adresses privées, métadonnées et domaines sensibles), HTTPS, timeouts, limites de taille et validation de chaque redirection. `LISTING_PHOTO_BLOCKED_DOMAINS` ajoute des domaines à bloquer ; il ne s’agit pas d’une whitelist.
- La confirmation dans l’UI enregistre uniquement les candidats sélectionnés via les API photos existantes, avec `detection_id`. L’ajout direct d’une photo ne valide toujours pas son MIME, sa taille ou sa disponibilité distante.

## docs 1.7.0 — API 1.7.0 — 2026-12-28

- Ajout de `propose_business_action_creation`, `propose_business_action_update`, `propose_business_action_activation` et `list_business_action_definition_proposals`, portant le MCP à 28 outils statiques. Ces outils créent ou lisent des propositions, sans droit d’approbation ou d’exécution.
- La migration additive 0008 conserve les définitions proposées avec justification, idempotence et versions. Seule la revue utilisateur dans l’UI applique le changement, avec audit avant/après ; l’agent ne choisit aucun exécuteur et une modification préserve l’exécuteur allowlisté existant.

## docs 1.6.0 — API 1.6.0 — 2026-12-28

- Ajout de `add_property_photo` et `set_property_cover_photo`, portant le MCP à 24 outils statiques, avec approbation utilisateur, version optimiste et auteur de photo tracée.
- L’ajout MCP est idempotent et peut sélectionner la couverture dans la même transaction. Aucun appel distant ne vérifie le MIME, la taille ou la disponibilité réelle de l’image ; le repli UI existant est conservé.

## docs 1.5.0 — API 1.5.0 — 2026-12-28

- Ajout du 22e outil MCP statique `recompute_travel_times`, aligné sur la route REST de recalcul et soumis à approbation utilisateur explicite.
- Le contexte horaire est validé, les tâches actives ne sont pas dupliquées et les estimations valides non expirées restent réutilisées.

## docs 1.4.0 — API 1.4.0 — 2026-12-28

- PRIM redevient le fournisseur unique pour le géocodage et les trajets ; BAN/MOTIS est désactivé dans la fabrique, Wrangler, l’API et l’UI, sans suppression de ses archives.
- Les appels utilisent `/marketplace/v2/navitia`, l’en-tête `apikey`, les dates Navitia en heure de Paris, `count=3` et les modes `walking[]` validés par le prototype.
- Le multimodal reprend les paramètres du script de référence ; la marche seule conserve `direct_path=only` et reste soumise à validation explicite.
- La route authentifiée et l’onglet `Clé PRIM` sont rétablis, avec provisioning du coffre AES au bootstrap et aux déploiements.

## docs 1.3.0 — API 1.3.0 — 2026-12-28

- PRIM désactivé dans la fabrique, l’API et l’UI, sans clé demandée ni appel de repli ; les anciennes données restent isolées pour le rollback.
- Géocodage BAN avec score, type et revue `geocode_result_id` des adresses ambiguës ; marche Géoplateforme et multimodal MOTIS séparés, sans addition de durées ni temps réel.
- Estimations théoriques avec contexte, versions moteur/GTFS/OSM et validité dans les API, MCP, cartes et exports ; erreurs de timeout, quota, réponse invalide, absence de route et GTFS expiré distinguées.
- Cache partitionné par `provider_key`, tables additives préservant les fournisseurs et ancien historique, avec TTL maximal de sept jours inchangé.
- Prototype réel MOTIS `v2.11.4` : import de 59,814 s et couvertures locales de 40/40 en multimodal, marche MOTIS et marche Géoplateforme ; recette de l’infrastructure cible et du retour arrière encore requise.

## docs 1.2.0 — API 1.2.0 — 2026-12-28

- Initialisation atomique du compte unique à la première connexion, sans mot de passe prédéfini.
- Clé PRIM saisie et remplacée dans l’UI authentifiée, chiffrée AES-GCM et jamais renvoyée par l’API.
- Bootstrap et mises à jour Cloudflare exécutés localement avec SSO Wrangler, exports D1 locaux automatiques et confirmations, sans R2.
- Diagnostics PRIM assainis et erreurs structurées par catégorie, sans journaliser les secrets ; la recette PRIM réelle reste externe.
- Catalogue d’actions déclaratives D1, trois outils MCP statiques, propositions idempotentes et revue utilisateur séparée de l’exécution allowlistée.
- Enrichissement d’adresse idempotent avec preuves UUID et photos utilisateur, 21 outils statiques, localisation agent toujours `proposed` et revue individuelle accepter/corriger/refuser.
- Synthèse utilisateur par défaut, photo significative additive `cover_photo`, résumés de carte et statuts textuels avec variante de contraste accessible.
- Cartes hiérarchisées sans masquer les incertitudes, export adapté aux capacités du navigateur et libellés métier français centralisés.
- Filtres repliés avec état persistant, pastilles appliquées supprimables et édition mobile avec annulation du brouillon.
- Configuration allégée avec listes résumées et création ou modification des destinations, statuts et métadonnées à la demande.
- États vides partagés entre la liste et l’export avec une action de reprise unique.

## docs 1.1.0 — API 1.1.0 — 2026-12-28

- Statuts `confirmed`, `approximate`, `disputed` et `unknown` pour les chambres, sans conversion de l’inconnu en zéro.
- Compteurs distincts pour chambres de service et pièces convertibles ; `living_room_m2` promu dans le noyau.
- Observations de prix, surface et configuration sourcées par URL et par date.
- Suivi manuel `last_verified_at`, `link_status` et `availability` des annonces.
- Propositions de fusion de doublons non destructives avec revue utilisateur.

## docs 1.0.0 — API 1.0.0 — 2026-12-28

- Première version du contrat MCP Streamable HTTP authentifié par Bearer.
- Outils statiques de lecture et d’écriture, documentation par `get_agent_documentation`.
- Noyau strict avec `bedrooms` obligatoire non nullable et créations idempotentes.
- Notes utilisateur et agent séparées, versions optimistes et historique des localisations.
- Filtres stricts à seuil individuel par destination et temps partiels explicitement indiqués.

Toute modification incompatible impose une nouvelle version API et une entrée dans ce journal.
