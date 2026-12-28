import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

function base64Url(bytes) {
  return Buffer.from(bytes).toString("base64url");
}

async function readHiddenPassword() {
  if (!process.stdin.isTTY) throw new Error("Exécution interactive TTY requise pour saisir le mot de passe sans l’afficher");
  process.stdout.write("Mot de passe unique (saisie masquée) : ");
  return new Promise((resolve, reject) => {
    let value = "";
    const stdin = process.stdin;
    const cleanup = () => {
      stdin.off("data", onData);
      stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write("\n");
    };
    const onData = (character) => {
      if (character === "\u0003") {
        cleanup();
        reject(new Error("Saisie annulée"));
        return;
      }
      if (character === "\r" || character === "\n") {
        cleanup();
        resolve(value);
        return;
      }
      if (character === "\u007f" || character === "\b") {
        value = value.slice(0, -1);
        return;
      }
      value += character;
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    stdin.on("data", onData);
  });
}

const password = await readHiddenPassword();
if (password.length < 12 || password.length > 200) throw new Error("Le mot de passe doit contenir entre 12 et 200 caractères");
const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
const iterations = 100_000;
const hash = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
const encoded = `pbkdf2_sha256$${iterations}$${base64Url(salt)}$${base64Url(hash)}`;
const outIndex = process.argv.indexOf("--out");
const target = path.resolve(outIndex >= 0 ? process.argv[outIndex + 1] : ".dev.vars");
let current = "";
try {
  current = await readFile(target, "utf8");
} catch {}
const lines = current.split(/\r?\n/).filter((line) => line && !line.startsWith("AUTH_PASSWORD_HASH="));
lines.push(`AUTH_PASSWORD_HASH=${encoded}`);
await writeFile(target, `${lines.join("\n")}\n`, { mode: 0o600 });
console.log(`Hash PBKDF2 écrit dans ${target} avec permissions 600. Aucune valeur secrète affichée.`);
