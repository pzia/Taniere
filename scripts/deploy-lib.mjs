import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";

export const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const localConfigPath = path.join(rootDir, "wrangler.local.jsonc");
export const statePath = path.join(rootDir, ".cloudflare", "state.json");
export const remoteEnvironments = ["preprod", "production"];
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
const npxCommand = process.platform === "win32" ? "npx.cmd" : "npx";

export function checkNodeVersion() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 12))
    throw new Error("Node.js 22.12.0 ou supérieur est requis");
}

export function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? rootDir,
    env: options.env ?? process.env,
    input: options.input,
    stdio: options.input === undefined ? "inherit" : ["pipe", "inherit", "inherit"],
  });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${command} ${args[0] ?? ""} a échoué avec le code ${result.status}`);
}

export function capture(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? rootDir,
    env: options.env ?? process.env,
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    if (options.allowFailure) return null;
    const detail = result.stderr.trim().slice(0, 2000);
    throw new Error(`${command} ${args[0] ?? ""} a échoué${detail ? ` : ${detail}` : ""}`);
  }
  return result.stdout;
}

export function wrangler(args, options = {}) {
  run(npxCommand, ["wrangler", ...args], options);
}

export function captureWrangler(args, options = {}) {
  return capture(npxCommand, ["wrangler", ...args], options);
}

export async function ask(question) {
  const interface_ = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await interface_.question(question)).trim();
  } finally {
    interface_.close();
  }
}

export async function confirm(question) {
  const answer = await ask(`${question} Tapez « oui » pour continuer : `);
  if (answer.normalize("NFC").toLowerCase() !== "oui") throw new Error("Opération annulée");
}

export function assertCleanMain() {
  const origin = capture("git", ["remote", "get-url", "origin"]).trim();
  if (!/github\.com[:/]pzia\/Taniere(?:\.git)?\/?$/i.test(origin))
    throw new Error("L’origine Git doit être pzia/Taniere sur GitHub");
  const branch = capture("git", ["symbolic-ref", "--short", "HEAD"]).trim();
  if (branch !== "main") throw new Error(`Le déploiement local doit partir de main, pas de ${branch}`);
  if (capture("git", ["status", "--porcelain"]).trim())
    throw new Error("L’arbre Git n’est pas propre ; committez ou rangez les changements avant de continuer");
}

export function runChecks() {
  for (const command of [
    "format:check",
    "lint",
    "typecheck",
    "docs:check",
    "db:check-migrations",
    "test",
    "build",
  ])
    run(npmCommand, ["run", command]);
  run(npmCommand, ["audit", "--audit-level=high"]);
}

export function parseJsonc(text) {
  let output = "";
  let inString = false;
  let escaped = false;
  let lineComment = false;
  let blockComment = false;
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    const next = text[index + 1];
    if (lineComment) {
      if (character === "\n") {
        lineComment = false;
        output += character;
      } else output += " ";
      continue;
    }
    if (blockComment) {
      if (character === "*" && next === "/") {
        blockComment = false;
        output += "  ";
        index += 1;
      } else output += character === "\n" ? "\n" : " ";
      continue;
    }
    if (inString) {
      output += character;
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') {
      inString = true;
      output += character;
    } else if (character === "/" && next === "/") {
      lineComment = true;
      output += "  ";
      index += 1;
    } else if (character === "/" && next === "*") {
      blockComment = true;
      output += "  ";
      index += 1;
    } else if (character === ",") {
      let lookahead = index + 1;
      while (lookahead < text.length) {
        while (/\s/.test(text[lookahead] ?? "")) lookahead += 1;
        if (text[lookahead] === "/" && text[lookahead + 1] === "/") {
          const end = text.indexOf("\n", lookahead + 2);
          lookahead = end < 0 ? text.length : end + 1;
        } else if (text[lookahead] === "/" && text[lookahead + 1] === "*") {
          const end = text.indexOf("*/", lookahead + 2);
          lookahead = end < 0 ? text.length : end + 2;
        } else break;
      }
      if (text[lookahead] !== "}" && text[lookahead] !== "]") output += character;
    } else output += character;
  }
  return JSON.parse(output);
}

export function loadTrackedConfig() {
  return parseJsonc(readFileSync(path.join(rootDir, "wrangler.jsonc"), "utf8"));
}

export function loadState() {
  if (!existsSync(statePath)) return { version: 1, accountId: "", environments: {} };
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  if (!state || typeof state !== "object" || typeof state.environments !== "object")
    throw new Error("État .cloudflare/state.json invalide");
  return state;
}

export function saveState(state) {
  mkdirSync(path.dirname(statePath), { recursive: true, mode: 0o700 });
  const temporary = `${statePath}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(state, null, 2)}\n`, { mode: 0o600 });
  renameSync(temporary, statePath);
}

export function environmentResourceNames(config, environment) {
  const environmentConfig = config.env?.[environment];
  if (!environmentConfig) throw new Error(`Environnement ${environment} absent de wrangler.jsonc`);
  const database = environmentConfig.d1_databases?.find((item) => item.binding === "DB");
  const queue = environmentConfig.queues?.producers?.find((item) => item.binding === "TRAVEL_QUEUE")?.queue;
  const deadLetterQueue = environmentConfig.queues?.consumers?.[0]?.dead_letter_queue;
  if (!environmentConfig.name || !database?.database_name || !queue || !deadLetterQueue)
    throw new Error(`Ressources incomplètes pour ${environment}`);
  return {
    workerName: environmentConfig.name,
    databaseName: database.database_name,
    queueName: queue,
    deadLetterQueue,
  };
}

function parseWhoami(output) {
  try {
    const parsed = JSON.parse(output);
    const entries = Array.isArray(parsed.accounts) ? parsed.accounts : [];
    return entries.map((entry) => ({
      id: entry.account_id ?? entry.id ?? entry.account?.id ?? "",
      name: entry.account_name ?? entry.name ?? entry.account?.name ?? "Compte Cloudflare",
    })).filter((entry) => /^[a-f0-9]{32}$/i.test(entry.id));
  } catch {
    return [];
  }
}

export async function ensureAuthenticated(state, requestedAccountId = "") {
  let output = captureWrangler(["whoami", "--json"], { allowFailure: true });
  let accounts = output === null ? [] : parseWhoami(output);
  if (!accounts.length) {
    console.log("Authentification Cloudflare requise : le SSO va s’ouvrir dans le navigateur.");
    wrangler(["login"]);
    output = captureWrangler(["whoami", "--json"], { allowFailure: true });
    accounts = output === null ? [] : parseWhoami(output);
  }
  if (!accounts.length) throw new Error("Le SSO Cloudflare n’a pas abouti ou aucun compte n’est accessible");
  const requested = requestedAccountId || state.accountId;
  let account = accounts.find((entry) => entry.id === requested);
  if (requested && !account) throw new Error("Le compte Cloudflare mémorisé n’est plus accessible");
  if (!account && accounts.length === 1) account = accounts[0];
  if (!account) {
    accounts.forEach((entry, index) => console.log(`${index + 1}. ${entry.name} (${entry.id})`));
    const answer = await ask("Numéro du compte Cloudflare à utiliser : ");
    account = accounts[Number(answer) - 1];
  }
  if (!account) throw new Error("Sélection de compte invalide");
  process.env.CLOUDFLARE_ACCOUNT_ID = account.id;
  state.accountId = account.id;
  saveState(state);
  return account;
}

function findDatabase(output, name) {
  try {
    const parsed = JSON.parse(output);
    const candidates = Array.isArray(parsed) ? parsed : parsed.databases ?? parsed.result ?? [];
    const databases = Array.isArray(candidates) ? candidates : [];
    const database = databases.find((entry) => entry.name === name);
    const id = database?.uuid ?? database?.database_id ?? database?.id ?? "";
    return /^[a-f0-9-]{36}$/i.test(id) ? id : "";
  } catch {
    return "";
  }
}

function outputContainsName(output, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^a-zA-Z0-9_-])${escaped}([^a-zA-Z0-9_-]|$)`, "m").test(output);
}

export function ensureResources(config, state, environment) {
  const names = environmentResourceNames(config, environment);
  const current = state.environments[environment] ?? {};
  state.environments[environment] = { ...current, ...names };
  if (!current.databaseId) {
    const listed = captureWrangler(["d1", "list", "--json"]);
    let databaseId = findDatabase(listed, names.databaseName);
    if (!databaseId) {
      captureWrangler(["d1", "create", names.databaseName, "--no-update-config"]);
      databaseId = findDatabase(captureWrangler(["d1", "list", "--json"]), names.databaseName);
      if (!databaseId) throw new Error(`Identifiant D1 introuvable pour ${names.databaseName}`);
      console.log(`Base D1 créée : ${names.databaseName}`);
    }
    state.environments[environment].databaseId = databaseId;
    saveState(state);
  }
  for (const queueName of [names.deadLetterQueue, names.queueName]) {
    const listed = captureWrangler(["queues", "list"]);
    if (!outputContainsName(listed, queueName)) {
      wrangler(["queues", "create", queueName]);
      console.log(`File créée : ${queueName}`);
    }
  }
  saveState(state);
  return state.environments[environment];
}

export function writeLocalConfig(config, state) {
  const local = structuredClone(config);
  local.account_id = state.accountId;
  for (const environment of remoteEnvironments) {
    const resource = state.environments[environment];
    const database = local.env?.[environment]?.d1_databases?.find((item) => item.binding === "DB");
    if (resource?.databaseId && database) database.database_id = resource.databaseId;
  }
  writeFileSync(localConfigPath, `${JSON.stringify(local, null, 2)}\n`, { mode: 0o600 });
  chmodSync(localConfigPath, 0o600);
}

function credentialsKeyPath(environment) {
  return path.join(rootDir, ".cloudflare", `${environment}-credentials-key`);
}

function readCredentialsKey(environment) {
  const key = readFileSync(credentialsKeyPath(environment), "utf8").trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(key) || Buffer.from(key, "base64url").length !== 32)
    throw new Error(`Clé locale du coffre invalide pour ${environment}`);
  return key;
}

export function ensureCredentialsKey(state, environment, options = {}) {
  const resource = state.environments[environment];
  const keyPath = credentialsKeyPath(environment);
  let key;
  if (existsSync(keyPath) && !options.rotate) key = readCredentialsKey(environment);
  else {
    if (resource?.credentialsKeyCreated && !options.rotate && !options.allowRecovery)
      throw new Error(`La clé locale historique ${environment} est absente. Restaurez-la ou utilisez --rotate-credentials-key après confirmation.`);
    if (!options.create && !options.rotate)
      throw new Error(`Clé du coffre absente pour ${environment} ; exécutez le bootstrap`);
    key = randomBytes(32).toString("base64url");
    mkdirSync(path.dirname(keyPath), { recursive: true, mode: 0o700 });
    const temporary = `${keyPath}.tmp`;
    writeFileSync(temporary, `${key}\n`, { mode: 0o600 });
    renameSync(temporary, keyPath);
    chmodSync(keyPath, 0o600);
  }
  wrangler(["secret", "put", "CREDENTIALS_KEK", "--config", localConfigPath, "--env", environment], { input: key });
  state.environments[environment].credentialsKeyCreated = true;
  saveState(state);
}

export function validateRemoteUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || url.pathname !== "/")
    throw new Error("L’URL de recette doit être une origine HTTPS sans chemin, requête ni fragment");
  return url.origin;
}

export function deployedUrl(output, environment, currentUrl, workerName) {
  const current = currentUrl ? validateRemoteUrl(currentUrl) : "";
  if (current && !new URL(current).hostname.toLowerCase().endsWith(".workers.dev"))
    return current;
  const clean = output.replace(/\x1b\[[0-9;]*m/g, "");
  const marker = `Deployed ${workerName} triggers`;
  const markerIndex = clean.indexOf(marker);
  const candidates = markerIndex >= 0 ? clean.slice(markerIndex + marker.length) : clean;
  const urls = candidates.match(/https:\/\/[a-z0-9.-]+\.workers\.dev\/?/gi) ?? [];
  const expectedPrefix = `https://${workerName}.`.toLowerCase();
  const match = urls.find((url) => url.toLowerCase().startsWith(expectedPrefix));
  if (match) return validateRemoteUrl(match);
  if (current && new URL(current).hostname.toLowerCase().startsWith(`${workerName.toLowerCase()}.`))
    return current;
  throw new Error(`URL ${environment} du Worker ${workerName} introuvable ; renseignez-la dans .cloudflare/state.json puis relancez`);
}

function workerVersion(environment) {
  const output = capture(process.execPath, [path.join(rootDir, "scripts", "worker-version.mjs"), "--config", localConfigPath, "--env", environment], { allowFailure: true });
  const version = output?.trim() ?? "";
  if (version && !/^[a-zA-Z0-9_-]+$/.test(version)) throw new Error("Version Worker invalide");
  return version;
}

function smokeCredential(environment, name) {
  return process.env[`${environment.toUpperCase()}_SMOKE_${name}`] ?? process.env[`SMOKE_${name}`] ?? "";
}

export function validateSmokeCredentials() {
  for (const environment of remoteEnvironments) {
    const hasPassword = Boolean(smokeCredential(environment, "PASSWORD"));
    const hasMcpSecret = Boolean(smokeCredential(environment, "MCP_SECRET"));
    if (hasPassword !== hasMcpSecret)
      throw new Error(`Les identifiants de smoke ${environment} doivent être définis ensemble dans .env.deploy`);
  }
}

function runSmoke(environment, url, publicSmoke) {
  const password = smokeCredential(environment, "PASSWORD");
  const mcpSecret = smokeCredential(environment, "MCP_SECRET");
  if (!publicSmoke && Boolean(password) !== Boolean(mcpSecret))
    throw new Error(`Les identifiants de smoke ${environment} doivent être définis ensemble`);
  const env = {
    ...process.env,
    SMOKE_BASE_URL: url,
    SMOKE_PASSWORD: password,
    SMOKE_MCP_SECRET: mcpSecret,
  };
  if (publicSmoke || !password) env.SMOKE_PUBLIC = "1";
  else delete env.SMOKE_PUBLIC;
  run(process.execPath, [path.join(rootDir, "scripts", "smoke.mjs")], { env });
}

export function localBackupPath(environment, timestamp, revision) {
  if (!remoteEnvironments.includes(environment))
    throw new Error(`Environnement de sauvegarde invalide : ${environment}`);
  if (!/^[a-f0-9]{40}$/i.test(revision))
    throw new Error("Révision Git invalide pour la sauvegarde");
  const filename = `${timestamp}-${revision}.sql`;
  if (!/^[A-Za-z0-9][A-Za-z0-9.-]*$/.test(filename))
    throw new Error("Horodatage invalide pour la sauvegarde");
  return path.join(rootDir, ".cloudflare", "backups", environment, filename);
}

export function deployEnvironment(config, state, environment, options = {}) {
  const resource = state.environments[environment];
  if (!resource?.databaseId || !resource.databaseName)
    throw new Error(`Ressources ${environment} absentes ; exécutez le bootstrap`);
  writeLocalConfig(config, state);
  const previousVersion = workerVersion(environment);
  if (!previousVersion) console.log(`Aucune version Worker précédente pour ${environment} ; aucun rollback automatique ne sera possible.`);
  const revision = capture("git", ["rev-parse", "HEAD"]).trim();
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupPath = localBackupPath(environment, timestamp, revision);
  run(process.execPath, [
    path.join(rootDir, "scripts", "backup-d1.mjs"),
    "--config", localConfigPath,
    "--env", environment,
    "--database", resource.databaseName,
    "--output", backupPath,
  ]);
  wrangler(["d1", "migrations", "apply", resource.databaseName, "--remote", "--config", localConfigPath, "--env", environment]);
  const output = captureWrangler(["deploy", "--config", localConfigPath, "--env", environment]);
  const workerName = resource.workerName ?? config.env?.[environment]?.name;
  if (!workerName) throw new Error(`Nom du Worker ${environment} absent de la configuration`);
  resource.workerName = workerName;
  resource.url = deployedUrl(output, environment, resource.url, workerName);
  saveState(state);
  console.log(`Worker ${environment} déployé : ${resource.url}`);
  if (options.rotate || resource.credentialsKeyCreated) {
    ensureCredentialsKey(state, environment, options);
  }
  try {
    runSmoke(environment, resource.url, options.publicSmoke ?? false);
  } catch (error) {
    if (previousVersion) {
      console.log(`Échec du smoke ${environment} ; rollback Worker vers la version précédente, sans rollback D1.`);
      wrangler(["rollback", previousVersion, "--config", localConfigPath, "--env", environment, "--yes"]);
    }
    throw error;
  }
  console.log(`Déploiement ${environment} validé. Les migrations D1 n’ont pas été annulées.`);
  return resource.url;
}

export function loadDeployEnv() {
  const file = path.join(rootDir, ".env.deploy");
  if (!existsSync(file)) return;
  if (process.platform !== "win32" && (statSync(file).mode & 0o077) !== 0)
    throw new Error(".env.deploy doit être en permissions 600");
  const allowed = new Set([
    "SMOKE_PASSWORD",
    "SMOKE_MCP_SECRET",
    "SMOKE_FILTERS_JSON",
    "PREPROD_SMOKE_PASSWORD",
    "PREPROD_SMOKE_MCP_SECRET",
    "PRODUCTION_SMOKE_PASSWORD",
    "PRODUCTION_SMOKE_MCP_SECRET",
  ]);
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line);
    if (!match || !allowed.has(match[1])) throw new Error("Ligne .env.deploy invalide ou clé non autorisée");
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!process.env[match[1]]) process.env[match[1]] = value;
  }
}
