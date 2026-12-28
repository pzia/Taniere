import { writeFile } from "node:fs/promises";
import path from "node:path";

const labelIndex = process.argv.indexOf("--label");
const outIndex = process.argv.indexOf("--out");
const label = labelIndex >= 0 ? process.argv[labelIndex + 1] : "local";
if (!label || label.length > 80) throw new Error("Libellé de 1 à 80 caractères requis");
const secret = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
const keyHash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))).toString("hex");
const target = path.resolve(outIndex >= 0 ? process.argv[outIndex + 1] : ".mcp-secret.json");
await writeFile(target, `${JSON.stringify({ label, secret, key_hash: keyHash }, null, 2)}\n`, { mode: 0o600 });
console.log(`Secret et hash écrits dans ${target} avec permissions 600. Aucune valeur secrète affichée.`);
