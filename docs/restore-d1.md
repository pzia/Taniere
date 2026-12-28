# Restauration D1 locale et rétention des exports

La restauration d’essai se fait exclusivement dans une persistance D1 locale jetable. Le script `scripts/restore-d1.mjs` impose `--local`, exige un dossier `--persist-to` vide et refuse `--remote`, `--preview`, `--env` et `--tunnel`. Il ne supprime ni ne modifie une base distante.

## 1. Préconditions

- Disposer de Node.js 22.12+, des dépendances installées avec `npm ci` et de l’export SQL à tester.
- Identifier la version du schéma de l’export et la comparer aux migrations du commit à tester. Un export d’une version différente ne doit pas être déclaré compatible sans contrôle.
- Utiliser un répertoire temporaire privé, sur un disque chiffré si possible. Ne jamais utiliser le dossier de persistance d’une installation existante.
- Conserver séparément les éventuelles clés locales du coffre historique. Un export D1 ne contient pas la clé AES extérieure nécessaire pour déchiffrer d’anciennes données PRIM ; PRIM est désactivé et ces fichiers ne sont pas requis pour une nouvelle installation.
- Pour toute restauration réelle ultérieure, faire d’abord un nouvel export de la cible, prévoir une fenêtre de maintenance et obtenir une validation humaine. Ce document n’automatise aucune restauration distante.

## 2. Restaurer dans une base jetable

Depuis la racine du dépôt, avec un export local déjà présent sur le poste :

```bash
install -d -m 700 /tmp/taniere-restore-check
npm run restore:d1 -- \
  --database taniere \
  --file /chemin/prive/vers/export.sql \
  --persist-to /tmp/taniere-restore-check/d1
```

Le dossier `d1` doit être absent ou vide. Le script utilise la configuration Wrangler suivie par défaut ; ne pas ajouter d’environnement distant. Il affiche uniquement le chemin de persistance, pas le contenu SQL. Conserver l’export dans son emplacement privé et ne pas le copier dans le dépôt.

## 3. Contrôler le schéma et un échantillon

Les commandes suivantes utilisent uniquement la persistance jetable :

```bash
npx wrangler d1 execute taniere --local \
  --persist-to /tmp/taniere-restore-check/d1 \
  --command "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;" \
  --json

npx wrangler d1 execute taniere --local \
  --persist-to /tmp/taniere-restore-check/d1 \
  --command "SELECT id, bedrooms, bedrooms_status FROM properties LIMIT 5;" \
  --json
```

Vérifier la présence des tables attendues, les contraintes et les migrations, puis comparer un échantillon non sensible avec la source. Ne pas coller le résultat d’une base réelle dans un ticket : il peut contenir des adresses, des notes, des sessions ou des empreintes de secrets. Pour une preuve partageable, utiliser exclusivement une fixture fictive comme dans [le procès-verbal de restauration](./restore-evidence.md).

## 4. Smoke test de l’application

Construire les assets, puis démarrer le Worker uniquement sur le loopback :

```bash
npm run build
npx wrangler dev --local --ip 127.0.0.1 --port 8795 \
  --persist-to /tmp/taniere-restore-check/d1
```

Dans un second terminal :

```bash
SMOKE_BASE_URL=http://127.0.0.1:8795 SMOKE_PUBLIC=1 npm run smoke
```

Le smoke public vérifie la SPA et `/api/auth/status`. Arrêter ensuite le Worker avec Ctrl+C et vérifier que le port ne répond plus. Ne pas utiliser `--tunnel`, une adresse `0.0.0.0` ou une URL publique pour ce contrôle.

Le smoke public ne valide ni le déchiffrement de l’ancien coffre, ni MCP authentifié, ni les services BAN/MOTIS. Pour ces contrôles, créer des identifiants fictifs dans la base jetable et fournir les clés de test localement ; ne jamais réutiliser les secrets de production. Une restauration avec des données chiffrées sans la clé AES correspondante doit être considérée comme partiellement inutilisable jusqu’à rotation ou restauration privée de cette clé.

## 5. Retour arrière et limites

- Pour l’essai local, le retour arrière consiste à arrêter le Worker puis supprimer le répertoire jetable. La base source et les environnements distants n’ont pas été modifiés.
- Ne pas supprimer l’export original avant la fin des contrôles et la validation du retour arrière.
- Les migrations ne sont jamais annulées automatiquement. Une restauration sur un environnement réel exige une procédure manuelle séparée, un export préalable de la cible et une validation humaine ; le présent script ne doit pas être détourné avec des options distantes.
- Après une restauration réelle validée, le retour arrière utilise l’export pris immédiatement avant l’opération, avec les mêmes contrôles de schéma, d’échantillon et de smoke. Conserver les deux exports dans un stockage privé jusqu’à la clôture du changement.

## 6. Rétention, stockage et suppression

Les exports ne sont pas supprimés automatiquement. Le responsable de l’installation doit définir et noter une durée de rétention adaptée à sa politique privée, inventorier les fichiers et vérifier périodiquement qu’ils sont toujours nécessaires.

- Conserver `.cloudflare/backups/<env>/` dans un stockage privé, idéalement chiffré, avec des dossiers en mode 700 et des fichiers en mode 600.
- Ne jamais committer les exports, `.cloudflare/`, `.dev.vars`, `.env.deploy` ou `wrangler.local.jsonc`. Le contrôle `git check-ignore` est exécuté dans les tests.
- Conserver les clés AES dans une sauvegarde privée distincte des exports, avec un contrôle d’accès aussi strict. Ne pas les envoyer dans un ticket ou une conversation.
- Pour la suppression, arrêter les processus qui utilisent les fichiers, supprimer les exports arrivés à échéance avec une méthode d’effacement sécurisé adaptée au support (`shred -u` lorsque le système de fichiers le garantit, ou effacement cryptographique du volume chiffré), puis vérifier l’absence des fichiers et des copies temporaires.
- Sur SSD ou stockage avec snapshots, `shred` seul ne garantit pas l’effacement de toutes les copies. Préférer le chiffrement du volume et la suppression sécurisée de la clé ou du volume selon la politique de sauvegarde.

La preuve datée et ses limites sont consignées dans [docs/restore-evidence.md](./restore-evidence.md).
