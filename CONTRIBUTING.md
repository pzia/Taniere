# Contribuer

1. Créer une branche `vibe/<sujet>-<suffix>` depuis `main`.
2. Respecter le style TypeScript strict, les requêtes préparées et les validations Zod partagées.
3. Ne jamais committer `.dev.vars`, `.mcp-secret*`, `.cloudflare/`, `wrangler.local.jsonc`, `.env.deploy`, des adresses réelles, des tokens ou des exports D1.
4. Ajouter ou adapter les tests unitaires et D1 pour chaque règle métier. Les scripts de déploiement doivent avoir des tests de syntaxe et `--help` sans appel distant.
5. Exécuter `npm run format`, puis `npm run format:check`, `npm run lint`, `npm run typecheck`, `npm test`, `npm audit --audit-level=high` et `npm run build`.
6. Remplir tous les champs du template de pull request.

Tout changement touchant à l’authentification, aux secrets, à `wrangler.jsonc`, aux workflows, aux sauvegardes, à un domaine, à une suppression ou à une migration destructive porte l’étiquette `manual-required` et une revue humaine. La fusion est manuelle ; aucun workflow ne la déclenche automatiquement.

Les migrations sont additives et réversibles uniquement par une procédure manuelle. Ne jamais ajouter de suppression définitive de bien ou d’historique en v1. Le déploiement se fait uniquement depuis le poste utilisateur avec `npm run bootstrap` puis `npm run update:deploy`, jamais depuis la sandbox ou un merge GitHub.
