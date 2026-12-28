import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const arguments_ = process.argv.slice(2);
const help = `Usage : node bootstrap.mjs [--directory <chemin>] [options du bootstrap]

À exécuter depuis le dossier parent souhaité. Le script clone pzia/Taniere dans
./Taniere avec GitHub CLI si disponible, sinon avec Git, puis lance npm ci, les
contrôles, le SSO Cloudflare et le bootstrap de préproduction/production.

Options transmises :
  --account-id <id>           Compte Cloudflare à utiliser
  --rotate-credentials-key    Rotation explicite des coffres et des clés PRIM
  --directory <chemin>        Destination autre que ./Taniere
  -h, --help                  Affiche cette aide sans clonage ni appel Cloudflare`;

function fail(message) {
  console.error(message);
  process.exitCode = 1;
}

try {
  if (arguments_.includes("--help") || arguments_.includes("-h")) {
    console.log(help);
  } else {
    const directoryIndex = arguments_.indexOf("--directory");
    const scriptDirectory = path.dirname(fileURLToPath(import.meta.url));
    const insideRepository = existsSync(path.join(scriptDirectory, "scripts", "bootstrap.mjs"));
    const requestedDirectory = directoryIndex >= 0 ? arguments_[directoryIndex + 1] : "";
    if (directoryIndex >= 0 && !requestedDirectory) throw new Error("--directory attend un chemin");
    const target = path.resolve(requestedDirectory || (insideRepository ? scriptDirectory : path.join(process.cwd(), "Taniere")));
    const forwarded = [...arguments_];
    if (directoryIndex >= 0) forwarded.splice(directoryIndex, 2);
    if (!existsSync(target)) {
      mkdirSync(path.dirname(target), { recursive: true });
      const gh = spawnSync("gh", ["--version"], { stdio: "ignore" });
      const result = gh.status === 0
        ? spawnSync("gh", ["repo", "clone", "pzia/Taniere", target, "--", "--depth", "1"], { stdio: "inherit" })
        : spawnSync("git", ["clone", "--depth", "1", "https://github.com/pzia/Taniere.git", target], { stdio: "inherit" });
      if (result.error) throw result.error;
      if (result.status !== 0) throw new Error("Le clonage de pzia/Taniere a échoué");
    } else if (!existsSync(path.join(target, "scripts", "bootstrap.mjs"))) {
      if (readdirSync(target).length) throw new Error(`Le dossier ${target} existe et n’est pas une copie Taniere`);
      throw new Error(`Le dossier vide ${target} existe ; supprimez-le ou choisissez --directory`);
    } else {
      const origin = spawnSync("git", ["-C", target, "remote", "get-url", "origin"], { encoding: "utf8" });
      if (origin.status !== 0 || !/github\.com[:/]pzia\/Taniere(?:\.git)?\/?$/i.test(origin.stdout.trim()))
        throw new Error("La copie existante ne provient pas de pzia/Taniere");
    }
    const result = spawnSync(process.execPath, [path.join(target, "scripts", "bootstrap.mjs"), ...forwarded], {
      cwd: target,
      stdio: "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exitCode = result.status ?? 1;
  }
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
