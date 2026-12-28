import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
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
const bucket = argument("bucket");
const key = argument("key");
const directory = mkdtempSync(path.join(tmpdir(), "taniere-backup-"));
const output = path.join(directory, "backup.sql");

function wrangler(args) {
  const result = spawnSync("npx", ["wrangler", ...args], { stdio: "inherit", env: process.env });
  if (result.status !== 0) throw new Error(`Échec Wrangler : ${args[0]} ${args[1] ?? ""}`);
}

const configArgs = config ? ["--config", path.resolve(config)] : [];

try {
  wrangler(["d1", "export", database, "--remote", "--env", environment, ...configArgs, "--output", output, "--skip-confirmation"]);
  wrangler(["r2", "object", "put", `${bucket}/${key}`, "--file", output, "--remote", "--env", environment, ...configArgs, "--content-type", "application/sql", "--force"]);
  console.log(`Sauvegarde D1 envoyée dans le bucket privé ${bucket}/${key}. Contenu non journalisé.`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
