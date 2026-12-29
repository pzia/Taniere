import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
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
  "scripts/restore-d1.mjs",
  "scripts/smoke.mjs",
  "scripts/generate-credentials-kek.mjs",
  "scripts/benchmark-mobility.mjs",
  "scripts/mobility-benchmark-data.mjs",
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
    "scripts/restore-d1.mjs",
    "scripts/benchmark-mobility.mjs",
  ])("affiche l’aide de %s sans clonage, SSO ni déploiement", (script) => {
    const result = node([script, "--help"]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("Usage");
  });

  it("parse le JSONC et dérive les ressources et sauvegardes locales", () => {
    const library = pathToFileURL(
      path.join(root, "scripts", "deploy-lib.mjs"),
    ).href;
    const program = `
      import path from "node:path";
      import { loadTrackedConfig, environmentResourceNames, localBackupPath, parseJsonc, validateRemoteUrl } from ${JSON.stringify(library)};
      const parsed = parseJsonc('{"url":"https://example.invalid/*",/* commentaire */"items":[1,2,],// commentaire\\n}');
      if (parsed.url !== "https://example.invalid/*" || parsed.items.length !== 2) throw new Error("JSONC invalide");
      const config = loadTrackedConfig();
      for (const environment of ["preprod", "production"]) {
        const names = environmentResourceNames(config, environment);
        if (!names.databaseName || !names.queueName || !names.deadLetterQueue || "backupBucket" in names) throw new Error("Ressources invalides");
      }
      const revision = "a".repeat(40);
      const timestamp = "2026-12-28T10-00-00-000Z";
      const backup = localBackupPath("preprod", timestamp, revision);
      const expected = path.join(process.cwd(), ".cloudflare", "backups", "preprod", timestamp + "-" + revision + ".sql");
      if (backup !== expected) throw new Error("Chemin de sauvegarde invalide");
      if (validateRemoteUrl("https://taniere.example.com/") !== "https://taniere.example.com") throw new Error("URL HTTPS refusée");
      let refused = false;
      try { validateRemoteUrl("http://taniere.example.com/"); } catch { refused = true; }
      if (!refused) throw new Error("URL HTTP distant acceptée");
    `;
    const result = node(["--input-type=module", "--eval", program]);
    expect(result.status, result.stderr).toBe(0);
  });

  it("active fetch_redirect_error pour DVF dans chaque environnement", () => {
    const library = pathToFileURL(
      path.join(root, "scripts", "deploy-lib.mjs"),
    ).href;
    const program = `
      import { loadTrackedConfig } from ${JSON.stringify(library)};
      const config = loadTrackedConfig();
      for (const environment of [null, "preprod", "production"]) {
        const override = environment ? config.env[environment].compatibility_flags : null;
        const flags = override ?? config.compatibility_flags;
        if (!Array.isArray(flags) || !flags.includes("fetch_redirect_error")) {
          throw new Error("fetch_redirect_error absent pour " + (environment ?? "dev"));
        }
      }
    `;
    const result = node(["--input-type=module", "--eval", program]);
    expect(result.status, result.stderr).toBe(0);
  });

  it.skipIf(process.platform === "win32")(
    "exporte D1 vers un fichier local protégé sans commande R2",
    () => {
      const directory = mkdtempSync(
        path.join(tmpdir(), "taniere-backup-test-"),
      );
      try {
        const bin = path.join(directory, "bin");
        mkdirSync(bin);
        const argumentsFile = path.join(directory, "arguments.json");
        const mockNpx = path.join(bin, "npx");
        writeFileSync(
          mockNpx,
          `#!/usr/bin/env node
const fs = require("node:fs");
fs.writeFileSync(process.env.MOCK_ARGS_FILE, JSON.stringify(process.argv.slice(2)));
const outputIndex = process.argv.indexOf("--output");
fs.writeFileSync(process.argv[outputIndex + 1], "SQL jetable");
`,
          { mode: 0o755 },
        );
        const output = path.join(directory, "backups", "preprod", "backup.sql");
        const result = spawnSync(
          process.execPath,
          [
            "scripts/backup-d1.mjs",
            "--env",
            "preprod",
            "--database",
            "taniere-preprod",
            "--output",
            output,
          ],
          {
            cwd: root,
            encoding: "utf8",
            env: {
              ...process.env,
              PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
              MOCK_ARGS_FILE: argumentsFile,
            },
            timeout: 30_000,
          },
        );
        expect(result.status, result.stderr).toBe(0);
        const args = JSON.parse(
          readFileSync(argumentsFile, "utf8"),
        ) as string[];
        expect(args.slice(0, 3)).toEqual(["wrangler", "d1", "export"]);
        expect(args).toContain("--remote");
        expect(args.some((argument) => /\br2\b/i.test(argument))).toBe(false);
        expect(readFileSync(output, "utf8")).toBe("SQL jetable");
        expect(statSync(output).mode & 0o077).toBe(0);
        expect(statSync(path.dirname(output)).mode & 0o077).toBe(0);
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it.skipIf(process.platform === "win32")(
    "restaure seulement dans une persistance locale vide et refuse le distant",
    () => {
      const directory = mkdtempSync(
        path.join(tmpdir(), "taniere-restore-test-"),
      );
      try {
        const bin = path.join(directory, "bin");
        mkdirSync(bin);
        const argumentsFile = path.join(directory, "arguments.json");
        const mockNpx = path.join(bin, "npx");
        writeFileSync(
          mockNpx,
          `#!/usr/bin/env node
const fs = require("node:fs");
fs.writeFileSync(process.env.MOCK_ARGS_FILE, JSON.stringify(process.argv.slice(2)));
`,
          { mode: 0o755 },
        );
        const exportFile = path.join(directory, "fixture.sql");
        writeFileSync(exportFile, "SQL fictif");
        const persistTo = path.join(directory, "empty");
        mkdirSync(persistTo);
        const env = {
          ...process.env,
          PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
          MOCK_ARGS_FILE: argumentsFile,
        };
        const args = [
          "scripts/restore-d1.mjs",
          "--database",
          "taniere-jetable",
          "--file",
          exportFile,
          "--persist-to",
          persistTo,
        ];
        const restored = spawnSync(process.execPath, args, {
          cwd: root,
          encoding: "utf8",
          env,
          timeout: 30_000,
        });
        expect(restored.status, restored.stderr).toBe(0);
        const wranglerArgs = JSON.parse(
          readFileSync(argumentsFile, "utf8"),
        ) as string[];
        expect(wranglerArgs.slice(0, 3)).toEqual(["wrangler", "d1", "execute"]);
        expect(wranglerArgs).toContain("--local");
        expect(wranglerArgs).not.toContain("--remote");
        expect(wranglerArgs).toContain("--persist-to");

        const refused = spawnSync(process.execPath, [...args, "--remote"], {
          cwd: root,
          encoding: "utf8",
          env,
          timeout: 30_000,
        });
        expect(refused.status).not.toBe(0);
        expect(refused.stderr).toContain("interdit");

        writeFileSync(path.join(persistTo, "existing"), "ne pas écraser");
        const nonEmpty = spawnSync(process.execPath, args, {
          cwd: root,
          encoding: "utf8",
          env,
          timeout: 30_000,
        });
        expect(nonEmpty.status).not.toBe(0);
        expect(nonEmpty.stderr).toContain("doit être vide");
      } finally {
        rmSync(directory, { recursive: true, force: true });
      }
    },
  );

  it("sélectionne l’URL du Worker déployé plutôt qu’une Version Preview URL", () => {
    const library = pathToFileURL(
      path.join(root, "scripts", "deploy-lib.mjs"),
    ).href;
    const program = `
      import { deployedUrl } from ${JSON.stringify(library)};
      const output = "Version Preview URL: https://abcd1234-taniere-production.exemple.workers.dev\\nDeployed taniere-production triggers\\n  https://taniere-production.exemple.workers.dev";
      const selected = deployedUrl(output, "production", "", "taniere-production");
      if (selected !== "https://taniere-production.exemple.workers.dev") throw new Error("Mauvaise URL sélectionnée: " + selected);
      const fallback = deployedUrl("Aucune URL", "production", "https://taniere.example.com", "taniere-production");
      if (fallback !== "https://taniere.example.com") throw new Error("Repli URL invalide");
      let previewRefused = false;
      try { deployedUrl("Aucune URL", "production", "https://abcd1234-taniere-production.exemple.workers.dev", "taniere-production"); } catch { previewRefused = true; }
      if (!previewRefused) throw new Error("Une URL de preview a été réutilisée");
    `;
    const result = node(["--input-type=module", "--eval", program]);
    expect(result.status, result.stderr).toBe(0);
  });

  it("affiche l’URL fautive dans les erreurs HTTP du smoke", () => {
    const smoke = pathToFileURL(path.join(root, "scripts", "smoke.mjs")).href;
    const program = `
      globalThis.fetch = async () => ({ ok: false, status: 404, url: "https://taniere.example.com/" });
      process.env.SMOKE_BASE_URL = "https://taniere.example.com";
      process.env.SMOKE_PUBLIC = "1";
      try {
        await import(${JSON.stringify(smoke)});
        throw new Error("Le smoke aurait dû échouer");
      } catch (error) {
        if (!error.message.includes("HTTP 404 sur https://taniere.example.com/")) throw error;
        console.log(error.message);
      }
    `;
    const result = node(["--input-type=module", "--eval", program]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(
      "HTTP 404 sur https://taniere.example.com/",
    );
  });

  it("garde les exports et les clés locales hors de Git", () => {
    const result = spawnSync(
      "git",
      [
        "check-ignore",
        "-v",
        ".cloudflare/backups/preprod/fixture.sql",
        ".cloudflare/preprod-credentials-key",
        ".cloudflare/production-credentials-key",
        ".env.deploy",
        ".dev.vars",
        "wrangler.local.jsonc",
      ],
      { cwd: root, encoding: "utf8" },
    );
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain(".gitignore");
  });

  it("ne conserve aucun appel R2 dans les scripts de déploiement", () => {
    for (const script of [
      "scripts/backup-d1.mjs",
      "scripts/restore-d1.mjs",
      "scripts/deploy-lib.mjs",
      "scripts/bootstrap.mjs",
      "scripts/update-and-deploy.mjs",
    ]) {
      expect(readFileSync(path.join(root, script), "utf8")).not.toMatch(
        /\br2\b/i,
      );
    }
  });
});
