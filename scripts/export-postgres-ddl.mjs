#!/usr/bin/env node
// Deterministic SQLite 3 -> PostgreSQL 16 DDL exporter.
// Reads src/sql/migrations/001..005*.sql and writes src/sql/postgres-schema.sql.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const MIGRATIONS_DIR = path.join(ROOT, "src", "sql", "migrations");
const OUTPUT_FILE = path.join(ROOT, "src", "sql", "postgres-schema.sql");

const MIGRATION_FILES = [
  "001_core_tenancy_crm.sql",
  "002_pipelines_comms_calendars.sql",
  "003_automation_commerce_sites.sql",
  "004_marketing_ai_memberships_agency.sql",
  "005_views_and_fts.sql",
];

function transformOutsideStrings(sql, fn) {
  let out = "";
  let inSingle = false;
  let buf = "";
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (ch === "'") {
      if (inSingle && sql[i + 1] === "'") {
        out += "''";
        i++;
        continue;
      }
      if (!inSingle) {
        out += fn(buf);
        buf = "";
        inSingle = true;
        out += ch;
      } else {
        inSingle = false;
        out += ch;
      }
    } else if (inSingle) {
      out += ch;
    } else {
      buf += ch;
    }
  }
  if (buf) out += fn(buf);
  return out;
}

function stripSqliteFtsAndTriggers(sql) {
  // Remove SQLite virtual table block (including its comment banner) and FTS triggers
  let out = sql.replace(
    /-- =+\r?\n-- Full-Text Search \(SQLite FTS5\)[^\n]*\r?\n-- =+\r?\n[\s\S]*$/i,
    "",
  );
  // Fallback if banner formatting ever changes
  out = out.replace(/CREATE\s+VIRTUAL\s+TABLE\b[\s\S]*?;\s*/gi, "");
  out = out.replace(/CREATE\s+TRIGGER\b[\s\S]*?\bEND;\s*/gi, "");
  return out;
}

function convertToPostgres(rawSql, filename) {
  let sql = rawSql.replace(/\r\n/g, "\n");

  // 1. Strip PRAGMA directives (SQLite-only)
  sql = sql.replace(/^\s*PRAGMA\s+[^;]+;\s*$/gim, "");

  // 2. Replace SQLite header notes cleanly
  sql = sql.replace(/SQLite 3 DDL \(idempotent, designed for PRAGMA foreign_keys = ON\)\./g, "PostgreSQL 16 DDL (converted deterministically from SQLite 3 source).");

  // 3. Strip SQLite FTS5 virtual table + sync triggers from 005
  if (filename.includes("005_")) {
    sql = sql.replace(/^-- FTS5:.*$/m, "-- Search: contacts.search_tsv (PostgreSQL tsvector generated column + GIN index)");
    sql = sql.replace(/\(FTS5\)/g, "(tsvector + GIN)");
    sql = stripSqliteFtsAndTriggers(sql);
  }

  // 4. payload_json TEXT NOT NULL DEFAULT '{}' -> JSONB NOT NULL DEFAULT '{}'::jsonb
  sql = sql.replace(
    /(\bpayload_json\s+)TEXT(\s+NOT\s+NULL\s+DEFAULT\s+)'\{\}'/g,
    "$1JSONB$2'{}'::jsonb",
  );

  // 5. Convert SQLite syntax outside single-quoted string literals
  sql = transformOutsideStrings(sql, (chunk) => {
    let c = chunk;
    // PostgreSQL uses CREATE OR REPLACE VIEW instead of CREATE VIEW IF NOT EXISTS
    c = c.replace(/\bCREATE\s+VIEW\s+IF\s+NOT\s+EXISTS\b/gi, "CREATE OR REPLACE VIEW");
    // REAL -> DOUBLE PRECISION
    c = c.replace(/\bREAL\b/g, "DOUBLE PRECISION");
    // GROUP_CONCAT -> STRING_AGG
    c = c.replace(/\bGROUP_CONCAT\s*\(/gi, "STRING_AGG(");
    return c;
  });

  // Clean up excessive blank lines
  sql = sql.replace(/\n{3,}/g, "\n\n").trim();

  // 6. Append PostgreSQL 16 tsvector generated column + GIN index for contacts
  if (filename.includes("005_")) {
    sql += `

-- =============================================================================
-- Full-Text Search (PostgreSQL 16 tsvector + GIN index) for contacts
-- =============================================================================
ALTER TABLE contacts
    ADD COLUMN IF NOT EXISTS search_tsv tsvector
    GENERATED ALWAYS AS (
        to_tsvector(
            'english',
            COALESCE(full_name, '') || ' ' ||
            COALESCE(email, '') || ' ' ||
            COALESCE(phone, '') || ' ' ||
            COALESCE(company_name, '') || ' ' ||
            COALESCE(source, '')
        )
    ) STORED;

CREATE INDEX IF NOT EXISTS idx_contacts_search_tsv ON contacts USING GIN (search_tsv);`;
  }

  return `-- Source: src/sql/migrations/${filename}\n${sql}\n`;
}

function main() {
  const sections = [
    [
      "-- =============================================================================",
      "-- ghl-export PostgreSQL 16 Schema (Generated Deterministically)",
      "-- Generator: scripts/export-postgres-ddl.mjs",
      "-- Sources:   src/sql/migrations/001..005",
      "-- =============================================================================",
      "",
    ].join("\n"),
  ];

  for (const filename of MIGRATION_FILES) {
    const filePath = path.join(MIGRATIONS_DIR, filename);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing migration file: ${filePath}`);
    }
    const raw = fs.readFileSync(filePath, "utf8");
    sections.push(convertToPostgres(raw, filename));
  }

  const output = sections.join("\n").replace(/\n{3,}/g, "\n\n");

  // Guardrail: ensure no SQLite-only constructs remain
  const forbidden = [
    { label: "PRAGMA", re: /\bPRAGMA\b/i },
    { label: "VIRTUAL TABLE", re: /\bVIRTUAL\s+TABLE\b/i },
    { label: "FTS5", re: /\bFTS5\b/i },
    { label: "AUTOINCREMENT", re: /\bAUTOINCREMENT\b/i },
    { label: "GROUP_CONCAT", re: /\bGROUP_CONCAT\b/i },
    { label: "CREATE VIEW IF NOT EXISTS", re: /\bCREATE\s+VIEW\s+IF\s+NOT\s+EXISTS\b/i },
    { label: "contacts_fts", re: /\bcontacts_fts\b/i },
  ];
  for (const check of forbidden) {
    if (check.re.test(output)) {
      throw new Error(`SQLite-only leftover detected in generated PG DDL: ${check.label}`);
    }
  }

  fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
  fs.writeFileSync(OUTPUT_FILE, output, "utf8");

  const tableCount = (output.match(/^CREATE TABLE IF NOT EXISTS /gm) ?? []).length;
  const indexCount = (output.match(/^CREATE INDEX IF NOT EXISTS /gm) ?? []).length;
  const viewCount = (output.match(/^CREATE OR REPLACE VIEW /gm) ?? []).length;
  const jsonbCount = (output.match(/\bJSONB NOT NULL DEFAULT '\{\}'::jsonb/g) ?? []).length;

  console.log(
    `Exported ${OUTPUT_FILE}: ${tableCount} tables, ${indexCount} indexes, ${viewCount} views, ${jsonbCount} JSONB payload_json columns, ${output.length} bytes.`,
  );
}

main();
