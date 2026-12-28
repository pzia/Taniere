# Preuve de restauration D1 jetable

- Début de la recette : `2026-12-28T12:26:33.928Z`.
- Fin des contrôles et fermeture du port : `2026-12-28T12:27:48.691Z`.
- Périmètre : uniquement des bases locales Wrangler sous `/tmp/taniere-restore-evidence`, avec une fixture fictive. Aucune commande `--remote`, aucun environnement de préproduction ou de production et aucune donnée réelle.

## Déroulement

1. Les migrations `0001_initial.sql` et `0002_user_credentials_and_encrypted_secrets.sql` ont été appliquées à une persistance source locale : 39 puis 3 commandes réussies.
2. Une ligne fictive a été insérée avec `address_label = "Fixture non sensible"`, `bedrooms = NULL` et `bedrooms_status = "unknown"`.
3. Un export SQL local a été produit avec `wrangler d1 export --local`, puis restauré avec :

   ```bash
   node scripts/restore-d1.mjs \
     --database taniere \
     --file /tmp/taniere-restore-evidence/exports/fixture.sql \
     --persist-to /tmp/taniere-restore-evidence/restored
   ```

   Résultat : 49 commandes exécutées avec succès dans la nouvelle persistance.

4. La requête `sqlite_master` a retourné 25 tables, dont `properties`, `property_locations`, `travel_times`, `user_credentials` et `encrypted_credentials`.
5. La requête de contrôle a retourné exactement la ligne fictive, avec `bedrooms: null` et `bedrooms_status: "unknown"`.
6. Le Worker a été démarré avec `--local --ip 127.0.0.1 --port 8795` sur la persistance restaurée. Le résultat du smoke public était :

   ```text
   Smoke public OK : SPA et statut d’authentification. setupRequired=true. Aucun compte créé.
   ```

7. Les processus du Worker ont été arrêtés et une nouvelle requête vers `127.0.0.1:8795` a échoué comme attendu : le port était fermé.
8. `git check-ignore -v` a confirmé l’exclusion de `.cloudflare/backups/preprod/fixture.sql`, des deux fichiers de clés locales, `.env.deploy`, `.dev.vars` et `wrangler.local.jsonc` par `.gitignore`.

## Limites de la preuve

Cette recette prouve la restauration locale du schéma et de la fixture, ainsi que le démarrage public de l’application. Elle ne prouve pas la compatibilité de toutes les versions historiques, le déchiffrement des secrets sans leur clé AES, les appels PRIM/MCP authentifiés ou une restauration distante. L’export SQL et les persistances temporaires ne sont pas commités ; ils ont été supprimés après la recette.
