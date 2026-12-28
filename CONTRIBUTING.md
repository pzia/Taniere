# Contribuer

1. Créer une branche `vibe/<sujet>-<suffix>` depuis `main`.
2. Respecter le style TypeScript strict, les requêtes préparées et les validations Zod partagées.
3. Ne jamais committer `.dev.vars`, `.mcp-secret*`, des adresses réelles, des tokens ou des exports D1.
4. Ajouter ou adapter les tests unitaires et D1 pour chaque règle métier.
5. Exécuter `npm run format`, puis `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`, `npm audit --audit-level=high` et `npm run build`.
6. Remplir tous les champs du template de pull request.

Tout changement touchant à l’authentification, aux secrets, à `wrangler.jsonc`, aux workflows, aux sauvegardes, à un domaine, à une suppression ou à une migration destructive porte l’étiquette `manual-required`. Le workflow de fusion vérifie aussi ces chemins indépendamment de l’étiquette.

Les migrations sont additives et réversibles uniquement par une procédure manuelle. Ne jamais ajouter de suppression définitive de bien ou d’historique en v1.
