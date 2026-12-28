import {
  assertCleanMain,
  checkNodeVersion,
  confirm,
  deployEnvironment,
  ensureAuthenticated,
  ensureResources,
  loadState,
  loadTrackedConfig,
  remoteEnvironments,
  rootDir,
  run,
  runChecks,
  writeLocalConfig,
} from "./deploy-lib.mjs";

const arguments_ = process.argv.slice(2);
const help = `Usage : node scripts/bootstrap.mjs [--account-id <id>] [--rotate-credentials-key]

Clone déjà effectué, installe les dépendances, vérifie main, ouvre le SSO
Cloudflare si nécessaire, crée ou réutilise les ressources préproduction et
production, puis demande confirmation avant chaque déploiement distant.

Options :
  --account-id <id>           Compte Cloudflare à utiliser sans sélection interactive
  --rotate-credentials-key    Remplace les clés du coffre historique après confirmation ;
                              les anciennes données chiffrées deviendront illisibles
  -h, --help                  Affiche cette aide sans appel Cloudflare`;

function option(name) {
  const index = arguments_.indexOf(name);
  return index >= 0 ? arguments_[index + 1] : "";
}

async function main() {
  if (arguments_.includes("--help") || arguments_.includes("-h")) {
    console.log(help);
    return;
  }
  const rotate = arguments_.includes("--rotate-credentials-key");
  const allowed = new Set(["--rotate-credentials-key", "--account-id"]);
  for (let index = 0; index < arguments_.length; index += 1) {
    const argument = arguments_[index];
    if (!allowed.has(argument)) throw new Error(`Argument inconnu : ${argument}`);
    if (argument === "--account-id") index += 1;
  }
  const accountId = option("--account-id");
  if (arguments_.includes("--account-id") && !/^[a-f0-9]{32}$/i.test(accountId))
    throw new Error("--account-id attend un identifiant Cloudflare de 32 caractères hexadécimaux");
  checkNodeVersion();
  assertCleanMain();
  run(process.platform === "win32" ? "npm.cmd" : "npm", ["ci"], { cwd: rootDir });
  runChecks();
  const config = loadTrackedConfig();
  const state = loadState();
  const account = await ensureAuthenticated(state, accountId);
  console.log(`Compte Cloudflare sélectionné : ${account.name} (${account.id})`);
  if (rotate)
    await confirm("La rotation rendra les anciennes données du coffre illisibles dans les deux environnements. Confirmer uniquement si cette perte historique est acceptée.");
  await confirm(`Créer ou réutiliser les bases D1, files et Workers dans le compte ${account.id}, puis déployer la préproduction avec une sauvegarde D1 locale. Des ressources payantes peuvent être concernées.`);
  for (const environment of remoteEnvironments) ensureResources(config, state, environment);
  writeLocalConfig(config, state);
  for (const environment of remoteEnvironments) {
    if (environment === "production")
      await confirm("Déployer maintenant en PRODUCTION après sauvegarde D1 et migrations.");
    deployEnvironment(config, state, environment, {
      create: true,
      rotate,
      publicSmoke: true,
    });
  }
  console.log(`Bootstrap terminé.\nProduction : ${state.environments.production.url}\nOuvrez cette URL, créez le mot de passe unique, puis consultez Configuration > Mobilité. Aucune clé PRIM n’est requise.`);
  console.log("Pour les prochaines versions : cd Taniere && npm run update:deploy");
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
