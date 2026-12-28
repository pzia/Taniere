import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import path from "node:path";

function argument(name, required = true) {
  const index = process.argv.indexOf(`--${name}`);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  if (required && !value) throw new Error(`--${name} est requis`);
  return value;
}

const environment = argument("env");
const config = argument("config", false);
const database = argument("database");
const output = path.resolve(argument("output"));
const temporary = `${output}.tmp-${process.pid}`;
const npxCommand = process.platform === "win32" ? "npx.cmd" : "npx";

function wrangler(args) {
  const result = spawnSync(npxCommand, ["wrangler", ...args], {
    stdio: "inherit",
    env: process.env,
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`Échec Wrangler : ${args[0]} ${args[1] ?? ""}`);
}

const configArgs = config ? ["--config", path.resolve(config)] : [];
if (existsSync(output))
  throw new Error(`La sauvegarde locale existe déjà : ${output}`);
mkdirSync(path.dirname(output), { recursive: true, mode: 0o700 });
chmodSync(path.dirname(output), 0o700);
rmSync(temporary, { force: true });

try {
  wrangler([
    "d1",
    "export",
    database,
    "--remote",
    "--env",
    environment,
    ...configArgs,
    "--output",
    temporary,
    "--skip-confirmation",
  ]);
  chmodSync(temporary, 0o600);
  renameSync(temporary, output);
  chmodSync(output, 0o600);
  console.log(
    `Sauvegarde D1 locale créée : ${output}. Contenu non journalisé.`,
  );
} finally {
  rmSync(temporary, { force: true });
}
