import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts", "check-migrations.mjs");

function check(sql: string) {
  const directory = mkdtempSync(
    path.join(tmpdir(), "taniere-migration-check-"),
  );
  try {
    mkdirSync(path.join(directory, "migrations"));
    writeFileSync(path.join(directory, "migrations", "0001_fixture.sql"), sql);
    return spawnSync(process.execPath, [script], {
      cwd: directory,
      encoding: "utf8",
      timeout: 30_000,
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

describe("contrôle des migrations additives", () => {
  it("accepte ADD COLUMN et les index sans altération destructive", () => {
    const result = check(
      "ALTER TABLE travel_times ADD COLUMN provider_key TEXT NOT NULL DEFAULT 'prim';\nCREATE INDEX travel_provider_idx ON travel_times(provider_key);",
    );
    expect(result.status, result.stderr).toBe(0);
  });

  it.each([
    "ALTER TABLE travel_times RENAME COLUMN context_key TO context;",
    "ALTER TABLE travel_times DROP COLUMN context_key;",
    "DROP TABLE travel_times;",
    "DELETE FROM travel_times;",
    "PRAGMA foreign_keys = OFF;",
  ])("refuse une migration destructive : %s", (sql) => {
    const result = check(sql);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("potentiellement destructive");
  });
});
