import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MIGRATIONS_DIR = join(__dirname, "migrations");

const SCHEMA_MIGRATIONS_DDL = `
CREATE TABLE IF NOT EXISTS schema_migrations (
    version         TEXT PRIMARY KEY,
    name            TEXT NOT NULL,
    checksum        TEXT,
    applied_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    payload_json    TEXT NOT NULL DEFAULT '{}',
    created_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`;

function sha256(content) {
  return createHash("sha256").update(content, "utf8").digest("hex");
}

export function getAppliedMigrations(db) {
  const hasTable = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'")
    .get();
  if (!hasTable) return [];
  return db
    .prepare("SELECT version, name, checksum, applied_at, created_at, updated_at FROM schema_migrations ORDER BY version ASC")
    .all();
}

export function runMigrations(db, { migrationsDir = DEFAULT_MIGRATIONS_DIR } = {}) {
  const dir = resolve(migrationsDir);
  if (!existsSync(dir)) {
    throw new Error(`Migrations directory not found: ${dir}`);
  }

  db.exec("PRAGMA foreign_keys = ON;");
  db.exec(SCHEMA_MIGRATIONS_DDL);

  const files = readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  const selectStmt = db.prepare("SELECT version, checksum FROM schema_migrations WHERE version = ?");
  const insertStmt = db.prepare(`
    INSERT INTO schema_migrations (version, name, checksum, applied_at, payload_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const applied = [];
  const skipped = [];

  for (const filename of files) {
    const fullPath = join(dir, filename);
    const sql = readFileSync(fullPath, "utf8");
    const checksum = sha256(sql);
    const existing = selectStmt.get(filename);

    if (existing) {
      skipped.push(filename);
      continue;
    }

    const now = new Date().toISOString();
    db.exec("BEGIN");
    try {
      db.exec(sql);
      insertStmt.run(
        filename,
        filename.replace(/\.sql$/i, ""),
        checksum,
        now,
        JSON.stringify({ filename, bytes: Buffer.byteLength(sql, "utf8") }),
        now,
        now,
      );
      db.exec("COMMIT");
      applied.push({ version: filename, checksum, appliedAt: now });
    } catch (err) {
      try {
        db.exec("ROLLBACK");
      } catch {
        // Ignore rollback failure if transaction was already aborted by SQLite.
      }
      throw new Error(`Migration failed (${filename}): ${err.message}`, { cause: err });
    }
  }

  // Re-assert FK enforcement after migrations.
  db.exec("PRAGMA foreign_keys = ON;");

  return {
    applied,
    skipped,
    total: files.length,
    migrations: getAppliedMigrations(db),
  };
}
