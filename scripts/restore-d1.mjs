import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
} from "node:fs";
import path from "node:path";

function argument(name, required = true) {
  const index = process.argv.indexOf(`--${name}`);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (required && !value) throw new Error(`--${name} est requis`);
  return value;
}

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(
    "Usage: node scripts/restore-d1.mjs --database <nom-local> --file <export.sql> --persist-to <dossier-vide> [--config <wrangler.jsonc>]\n" +
      "Restaure uniquement dans une persistance D1 locale jetable ; aucun appel distant.",
  );
  process.exit(0);
}

for (const forbidden of ["--remote", "--preview", "--env", "--tunnel", "-e"]) {
  if (
    process.argv.some(
      (argument) =>
        argument === forbidden || argument.startsWith(`${forbidden}=`),
    )
  ) {
    throw new Error(`${forbidden} est interdit pour une restauration jetable locale`);
  }
}

const database = argument("database");
const file = path.resolve(argument("file"));
const persistTo = path.resolve(argument("persist-to"));
const config = argument("config", false);
if (!existsSync(file) || !statSync(file).isFile()) {
  throw new Error(`Export SQL introuvable : ${file}`);
}
if (existsSync(persistTo) && readdirSync(persistTo).length > 0) {
  throw new Error("Le dossier --persist-to doit être vide pour éviter tout écrasement");
}
mkdirSync(persistTo, { recursive: true, mode: 0o700 });
chmodSync(persistTo, 0o700);

const npxCommand = process.platform === "win32" ? "npx.cmd" : "npx";
const configArgs = config ? ["--config", path.resolve(config)] : [];
const result = spawnSync(
  npxCommand,
  [
    "wrangler",
    "d1",
    "execute",
    database,
    "--local",
    "--file",
    file,
    "--persist-to",
    persistTo,
    "--yes",
    ...configArgs,
  ],
  { stdio: "inherit", env: process.env },
);
if (result.error) throw result.error;
if (result.status !== 0) {
  throw new Error(`Échec de la restauration D1 locale avec le code ${result.status}`);
}
console.log(
  `Restauration D1 locale terminée dans ${persistTo}. Contenu non journalisé.`,
);
