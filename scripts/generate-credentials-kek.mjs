import { chmod, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const target = path.resolve(".dev.vars");
let current = "";
try {
  current = await readFile(target, "utf8");
} catch {}
const lines = current.split(/\r?\n/).filter((line) => line && !line.startsWith("CREDENTIALS_KEK="));
const key = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
lines.push(`CREDENTIALS_KEK=${key}`);
await writeFile(target, `${lines.join("\n")}\n`, { mode: 0o600 });
await chmod(target, 0o600);
console.log(`Clé du coffre local écrite dans ${target} avec permissions 600. Aucune valeur secrète affichée.`);
console.log("Si une clé PRIM était déjà chiffrée avec une ancienne clé locale, saisissez-la à nouveau dans l’UI.");
