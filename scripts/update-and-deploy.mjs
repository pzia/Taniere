import path from "node:path";
import {
  assertCleanMain,
  capture,
  checkNodeVersion,
  confirm,
  deployEnvironment,
  ensureAuthenticated,
  loadDeployEnv,
  loadState,
  loadTrackedConfig,
  rootDir,
  run,
  runChecks,
  validateSmokeCredentials,
  writeLocalConfig,
} from "./deploy-lib.mjs";

const arguments_ = process.argv.slice(2);
const help = `Usage : npm run update:deploy

Depuis une copie locale propre de pzia/Taniere sur main :
  1. git pull --ff-only, relais si les scripts changent, puis npm ci ;
  2. tous les contrôles, tests, audit et build ;
  3. sauvegarde D1 vers R2 privé, migrations et déploiement préproduction ;
  4. smoke test puis rollback Worker uniquement si ce smoke échoue ;
  5. après confirmation, même chaîne en production.

Le SSO Wrangler existant est réutilisé. Sans identifiants SMOKE dans
.env.deploy, seul le smoke public SPA/auth est exécuté.
Aucune migration D1 n’est annulée automatiquement.`;

async function main() {
  if (arguments_.includes("--help") || arguments_.includes("-h")) {
    console.log(help);
    return;
  }
  if (arguments_.length) throw new Error(`Arguments inconnus : ${arguments_.join(", ")}`);
  checkNodeVersion();
  loadDeployEnv();
  validateSmokeCredentials();
  assertCleanMain();
  const previousRevision = capture("git", ["rev-parse", "HEAD"], { cwd: rootDir }).trim();
  run("git", ["pull", "--ff-only"], { cwd: rootDir });
  assertCleanMain();
  const nextRevision = capture("git", ["rev-parse", "HEAD"], { cwd: rootDir }).trim();
  if (previousRevision !== nextRevision) {
    console.log("Les scripts ont été mis à jour ; relais vers leur nouvelle version avant le déploiement.");
    run(process.execPath, [path.join(rootDir, "scripts", "update-and-deploy.mjs"), ...arguments_], { cwd: rootDir });
    return;
  }
  run(process.platform === "win32" ? "npm.cmd" : "npm", ["ci"], { cwd: rootDir });
  runChecks();
  const config = loadTrackedConfig();
  const state = loadState();
  if (!state.accountId || !state.environments.preprod?.databaseId || !state.environments.production?.databaseId)
    throw new Error("Bootstrap local introuvable ou incomplet ; exécutez d’abord npm run bootstrap");
  await ensureAuthenticated(state);
  writeLocalConfig(config, state);
  deployEnvironment(config, state, "preprod");
  await confirm("Préproduction validée. Déployer maintenant en PRODUCTION après une nouvelle sauvegarde D1 et les migrations.");
  deployEnvironment(config, state, "production");
  console.log(`Mise à jour terminée : ${state.environments.production.url}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
