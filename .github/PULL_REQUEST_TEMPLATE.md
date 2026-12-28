## Summary

- Décrivez les changements fonctionnels et techniques.

## Verification

- Commandes exécutées et résultats (format, lint, typage, tests D1 et scripts, audit, build Wrangler).

## Risk

- Cochez les changements à risque : migration destructive, authentification, secret, infrastructure, workflow, domaine ou suppression.
- Ajoutez l’étiquette `manual-required` si l’un de ces cas s’applique.

## Deployment

- Déploiement local uniquement : précisez l’impact sur `bootstrap.mjs`, `npm run bootstrap`, `npm run update:deploy`, les ressources Cloudflare et la recette nécessaire.
- Ne demandez aucun token, mot de passe ou secret PRIM dans la PR.
