import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const directory = path.resolve("migrations");
const files = (await readdir(directory))
  .filter((file) => file.endsWith(".sql"))
  .sort();
const destructive =
  /\b(DROP|TRUNCATE)\b|\bDELETE\s+FROM\b|\bPRAGMA\s+foreign_keys\s*=\s*OFF\b|\bALTER\b(?!\s+TABLE\s+[A-Za-z_][A-Za-z0-9_]*\s+ADD\s+COLUMN\b)/i;
for (const file of files) {
  const sql = await readFile(path.join(directory, file), "utf8");
  if (destructive.test(sql))
    throw new Error(
      `Migration potentiellement destructive : ${file}. Étiquette manual-required et revue humaine requises.`,
    );
}
console.log(`${files.length} migration(s) non destructive(s) validée(s).`);
