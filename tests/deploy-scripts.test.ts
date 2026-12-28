import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scripts = [
  "bootstrap.mjs",
  "scripts/bootstrap.mjs",
  "scripts/update-and-deploy.mjs",
  "scripts/deploy-lib.mjs",
  "scripts/backup-d1.mjs",
  "scripts/smoke.mjs",
  "scripts/generate-credentials-kek.mjs",
];

function node(args: string[]) {
  return spawnSync(process.execPath, args, {
    cwd: root,
    encoding: "utf8",
    timeout: 30_000,
  });
}

describe("scripts de déploiement local", () => {
  it.each(scripts)("valide la syntaxe de %s sans appel distant", (script) => {
    const result = node(["--check", script]);
    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    "bootstrap.mjs",
    "scripts/bootstrap.mjs",
    "scripts/update-and-deploy.mjs",
  ])("affiche l’aide de %s sans clonage, SSO ni déploiement", (script) => {
    const result = node([script, "--help"]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("Usage");
  });

  it("parse le JSONC et dérive les ressources sans modifier la configuration", () => {
    const library = pathToFileURL(
      path.join(root, "scripts", "deploy-lib.mjs"),
    ).href;
    const program = `
      import { loadTrackedConfig, environmentResourceNames, parseJsonc, validateRemoteUrl } from ${JSON.stringify(library)};
      const parsed = parseJsonc('{"url":"https://example.invalid/*",/* commentaire */"items":[1,2,],// commentaire\\n}');
      if (parsed.url !== "https://example.invalid/*" || parsed.items.length !== 2) throw new Error("JSONC invalide");
      const config = loadTrackedConfig();
      for (const environment of ["preprod", "production"]) {
        const names = environmentResourceNames(config, environment);
        if (!names.databaseName || !names.queueName || !names.deadLetterQueue || !names.backupBucket) throw new Error("Ressources absentes");
      }
      if (validateRemoteUrl("https://taniere.example.com/") !== "https://taniere.example.com") throw new Error("URL HTTPS refusée");
      let refused = false;
      try { validateRemoteUrl("http://taniere.example.com/"); } catch { refused = true; }
      if (!refused) throw new Error("URL HTTP distant acceptée");
    `;
    const result = node(["--input-type=module", "--eval", program]);
    expect(result.status, result.stderr).toBe(0);
  });
});
