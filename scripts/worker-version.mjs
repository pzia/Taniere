import { spawnSync } from "node:child_process";

const result = spawnSync("npx", ["wrangler", "versions", "list", "--json", ...process.argv.slice(2)], {
  encoding: "utf8",
  env: process.env,
});
if (result.status !== 0) throw new Error(`Impossible de lister les versions Worker : ${result.stderr}`);
let parsed;
try {
  parsed = JSON.parse(result.stdout);
} catch {
  throw new Error("Sortie JSON invalide de wrangler versions list");
}
const versions = Array.isArray(parsed) ? parsed : parsed.versions ?? [];
const current = versions[0];
const id = current?.id ?? current?.version_id ?? current?.versionId ?? "";
if (!/^[a-zA-Z0-9_-]+$/.test(id) && id !== "") throw new Error("Identifiant de version Worker inattendu");
process.stdout.write(id);
