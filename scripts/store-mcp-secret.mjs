import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

function argument(name, fallback) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const input = path.resolve(argument("input", ".mcp-secret.json"));
const database = argument("database", "taniere");
const environment = argument("env", "");
const remote = process.argv.includes("--remote");
const payload = JSON.parse(readFileSync(input, "utf8"));
if (typeof payload.secret !== "string" || typeof payload.key_hash !== "string" || typeof payload.label !== "string") {
  throw new Error("Fichier de secret MCP invalide");
}
const digest = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(payload.secret))).toString("hex");
if (digest !== payload.key_hash || !/^[0-9a-f]{64}$/.test(digest)) throw new Error("Le hash ne correspond pas au secret");
if (!payload.label.trim() || payload.label.length > 80) throw new Error("Libellé MCP invalide");
const directory = mkdtempSync(path.join(tmpdir(), "taniere-mcp-"));
const sqlPath = path.join(directory, "store.sql");
const label = payload.label.replace(/'/g, "''");
try {
  writeFileSync(sqlPath, `INSERT INTO agent_keys (key_hash, label, created_at) VALUES ('${digest}', '${label}', '${new Date().toISOString()}')\nON CONFLICT(key_hash) DO UPDATE SET label = excluded.label, revoked_at = NULL;\n`, { mode: 0o600 });
  const args = ["wrangler", "d1", "execute", database, remote ? "--remote" : "--local", "--file", sqlPath];
  if (environment) args.push("--env", environment);
  const result = spawnSync("npx", args, { stdio: "inherit", env: process.env });
  if (result.status !== 0) throw new Error("Échec du stockage du hash MCP");
  console.log(`Hash MCP stocké pour le libellé ${payload.label}. Le secret brut n’a pas été transmis ni journalisé.`);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
