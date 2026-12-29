#!/usr/bin/env node
// Deterministic read-only GoHighLevel / LeadConnector exporter CLI.
// Exports a full location workspace into raw JSONL, SQLite (export.sqlite),
// PostgreSQL bundle (postgres/schema.sql + postgres/data.sql), media assets,
// audit log, and manifest.json without performing any mutating HTTP requests.

import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  DEFAULT_API_VERSION,
  DEFAULT_BASE_URL,
  EXPORTER_VERSION,
} from "../src/exporter/contract.mjs";
import { createAuthKeeper } from "../src/exporter/authKeeper.mjs";
import { createReadOnlyClient } from "../src/exporter/httpGuard.mjs";
import { createCheckpointStore } from "../src/exporter/checkpoint.mjs";
import { runAllHarvesters } from "../src/exporter/harvesters/index.mjs";
import { downloadQueuedMedia } from "../src/exporter/mediaDownloader.mjs";
import { createExportWriter } from "../src/exporter/loader.mjs";
import { exportPostgresBundle } from "../src/exporter/pgDump.mjs";
import { createExportDb } from "../src/storage.mjs";

const USAGE = `Usage: ghl-export [options]

Options:
  --location <id>        GHL location ID (required unless present in --session)
  --company <id>         GHL company/agency ID (default from --session or "cmp_exported")
  --out <dir>            Output directory (required; created with mode 0700)
  --base-url <url>       API base URL (default "${DEFAULT_BASE_URL}")
  --session <file.json>  Lifted browser session JSON file
  --pit <token>          Bearer PIT / OAuth token
  --api-version <ver>    API Version header (default "${DEFAULT_API_VERSION}")
  --concurrency <n>      Concurrent read-only requests (default 12)
  --skip-media           Skip binary media downloads
  --no-pg-dump           Skip Postgres SQL dump (enabled by default)
  --resume               Skip already-completed checkpoint tasks
  --vulture-refresh      Enable headless Vulture JWT refresh on 401
  --verify               Reopen export.sqlite and verify 0 FK violations and table counts
  --quiet                Suppress verbose per-resource progress lines
  --help                 Show this help message
`;

function parseArgs(argv) {
  const opts = {
    locationId: null,
    companyId: null,
    outDir: null,
    baseUrl: DEFAULT_BASE_URL,
    sessionPath: null,
    pitToken: null,
    apiVersion: DEFAULT_API_VERSION,
    concurrency: 12,
    skipMedia: false,
    pgDump: true,
    resume: false,
    vultureRefresh: false,
    verify: false,
    quiet: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      if (i + 1 >= argv.length) throw new Error(`Missing value for ${arg}`);
      i += 1;
      return argv[i];
    };
    switch (arg) {
      case "--location":
        opts.locationId = next();
        break;
      case "--company":
        opts.companyId = next();
        break;
      case "--out":
        opts.outDir = next();
        break;
      case "--base-url":
        opts.baseUrl = next();
        break;
      case "--session":
        opts.sessionPath = next();
        break;
      case "--pit":
        opts.pitToken = next();
        break;
      case "--api-version":
        opts.apiVersion = next();
        break;
      case "--concurrency": {
        const n = Number(next());
        if (!Number.isFinite(n) || n < 1) throw new Error("--concurrency must be a positive integer");
        opts.concurrency = Math.floor(n);
        break;
      }
      case "--skip-media":
        opts.skipMedia = true;
        break;
      case "--no-pg-dump":
        opts.pgDump = false;
        break;
      case "--resume":
        opts.resume = true;
        break;
      case "--vulture-refresh":
        opts.vultureRefresh = true;
        break;
      case "--verify":
        opts.verify = true;
        break;
      case "--quiet":
        opts.quiet = true;
        break;
      case "--help":
      case "-h":
        opts.help = true;
        break;
      default:
        throw new Error(`Unknown option: ${arg}`);
    }
  }
  return opts;
}

function readSessionMetadata(sessionPath) {
  if (!sessionPath || !existsSync(sessionPath)) return {};
  try {
    const parsed = JSON.parse(readFileSync(sessionPath, "utf8"));
    return {
      locationId: parsed.locationId || parsed.location_id || parsed.activeLocationId || null,
      companyId: parsed.companyId || parsed.company_id || null,
    };
  } catch (err) {
    throw new Error(`Failed to read session metadata from ${sessionPath}: ${err.message}`);
  }
}

function ensurePrivateDir(dirPath) {
  mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  try {
    chmodSync(dirPath, 0o700);
  } catch {
    // Ignore on filesystems that do not support chmod.
  }
}

function computeAuditSummary(client, auditLogPath) {
  if (typeof client?.getStats === "function") {
    const s = client.getStats();
    return {
      totalRequests: Number(s?.totalRequests ?? s?.requests ?? 0),
      okRequests: Number(s?.okRequests ?? 0),
      forbiddenCount: Number(s?.forbiddenCount ?? 0),
      notFoundCount: Number(s?.notFoundCount ?? 0),
      mutatingRequests: Number(s?.mutatingRequests ?? s?.mutating ?? 0),
      blockedCount: Number(s?.blockedCount ?? s?.blocked ?? 0),
      errors: Number(s?.errorCount ?? s?.errors ?? 0),
      retries: Number(s?.retries ?? 0),
      bytesReceived: Number(s?.bytesReceived ?? 0),
      auditLogPath,
    };
  }
  if (typeof client?.getAuditSummary === "function") {
    const s = client.getAuditSummary();
    return {
      totalRequests: Number(s?.totalRequests ?? s?.requests ?? 0),
      mutatingRequests: Number(s?.mutatingRequests ?? s?.mutating ?? 0),
      blockedCount: Number(s?.blockedCount ?? s?.blocked ?? 0),
      errors: Number(s?.errors ?? 0),
      auditLogPath,
    };
  }
  if (typeof client?.auditSummary === "function") {
    const s = client.auditSummary();
    return {
      totalRequests: Number(s?.totalRequests ?? s?.requests ?? 0),
      mutatingRequests: Number(s?.mutatingRequests ?? s?.mutating ?? 0),
      blockedCount: Number(s?.blockedCount ?? s?.blocked ?? 0),
      errors: Number(s?.errors ?? 0),
      auditLogPath,
    };
  }
  if (client?.audit && typeof client.audit === "object") {
    const s = client.audit;
    return {
      totalRequests: Number(s.totalRequests ?? s.requests ?? 0),
      mutatingRequests: Number(s.mutatingRequests ?? s.mutating ?? 0),
      blockedCount: Number(s.blockedCount ?? s.blocked ?? 0),
      errors: Number(s.errors ?? 0),
      auditLogPath,
    };
  }
  let totalRequests = 0;
  let mutatingRequests = 0;
  let blockedCount = 0;
  let errors = 0;
  if (existsSync(auditLogPath)) {
    const lines = readFileSync(auditLogPath, "utf8").split("\n").filter(Boolean);
    for (const line of lines) {
      try {
        const entry = JSON.parse(line);
        if (entry.blocked) blockedCount += 1;
        else totalRequests += 1;
        const method = String(entry.method || "").toUpperCase();
        if (!entry.blocked && method && method !== "GET" && method !== "HEAD" && method !== "POST") {
          mutatingRequests += 1;
        }
        if (entry.mutating && !entry.blocked) mutatingRequests += 1;
        if (entry.error || (Number(entry.status) >= 400)) errors += 1;
      } catch {
        // Ignore malformed trailing lines.
      }
    }
  }
  return { totalRequests, mutatingRequests, blockedCount, errors, auditLogPath };
}

function getFkViolations(db) {
  if (!db) return [];
  try {
    return db.prepare("PRAGMA foreign_key_check").all();
  } catch {
    return [];
  }
}

export async function runGhlExport(options = {}) {
  const startedAt = new Date().toISOString();
  const startedMs = Date.now();

  const sessionMeta = readSessionMetadata(options.sessionPath);
  const locationId = options.locationId || sessionMeta.locationId || null;
  const companyId = options.companyId || sessionMeta.companyId || "cmp_exported";
  const baseUrl = String(options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
  const apiVersion = options.apiVersion || DEFAULT_API_VERSION;
  const concurrency = Math.max(1, Math.floor(Number(options.concurrency ?? 12)));
  const skipMedia = Boolean(options.skipMedia);
  const pgDump = options.pgDump !== false;
  const resume = Boolean(options.resume);
  const vultureRefresh = Boolean(options.vultureRefresh);
  const verify = Boolean(options.verify);
  const quiet = Boolean(options.quiet);

  if (!locationId) {
    throw new Error("--location <id> is required (or must be present in --session)");
  }
  if (!options.outDir) {
    throw new Error("--out <dir> is required");
  }

  const outDir = resolve(options.outDir);
  ensurePrivateDir(outDir);

  const log = quiet
    ? () => {}
    : (...args) => console.error("[ghl-export]", ...args);

  const auditLogPath = join(outDir, "export-audit.jsonl");
  const checkpointDbPath = join(outDir, "checkpoint.sqlite");
  const exportSqlitePath = join(outDir, "export.sqlite");

  const authKeeper = createAuthKeeper({
    sessionPath: options.sessionPath || undefined,
    pitToken: options.pitToken || undefined,
    apiVersion,
    locationId,
    vultureRefresh,
  });

  const client = createReadOnlyClient({
    baseUrl,
    authKeeper,
    concurrency,
    auditLogPath,
  });

  const checkpoint = createCheckpointStore(checkpointDbPath);
  const writer = createExportWriter({ outDir, locationId, companyId });

  const mediaQueue = [];
  const recordCounts = {};
  let totalRecords = 0;
  let harvestSummary = null;
  let mediaResult = { queued: 0, downloaded: 0, deduped: 0, skipped: 0, failed: 0, totalBytes: 0 };
  let pgResult = null;
  let fkViolationsCount = 0;
  let finalizedManifest = null;

  try {
    log(`Starting read-only export for location=${locationId} company=${companyId} -> ${outDir}`);

    harvestSummary = await runAllHarvesters({
      client,
      locationId,
      companyId,
      checkpoint,
      resume,
      emitRecord: (collection, doc) => {
        if (collection) {
          recordCounts[collection] = (recordCounts[collection] || 0) + 1;
          totalRecords += 1;
        }
        return writer.writeRecord(collection, doc);
      },
      emitMedia: (item) => {
        if (item) mediaQueue.push(item);
      },
      log,
    });

    if (!skipMedia && mediaQueue.length > 0) {
      log(`Downloading ${mediaQueue.length} queued media assets (concurrency=${concurrency})`);
      const dl = await downloadQueuedMedia({
        client,
        queue: mediaQueue,
        outDir,
        concurrency,
        log,
      });
      if (dl?.urlToLocal?.size > 0 && typeof writer.attachLocalMedia === "function") {
        writer.attachLocalMedia(dl.urlToLocal);
      }
      mediaResult = {
        queued: mediaQueue.length,
        downloaded: Number(dl?.downloaded ?? dl?.ok ?? dl?.count ?? 0),
        deduped: Number(dl?.deduped ?? 0),
        skipped: Number(dl?.skipped ?? 0),
        failed: Number(dl?.failed ?? dl?.errors ?? 0),
        totalBytes: Number(dl?.totalBytes ?? 0),
      };
    } else {
      mediaResult = {
        queued: mediaQueue.length,
        downloaded: 0,
        deduped: 0,
        skipped: mediaQueue.length,
        failed: 0,
        totalBytes: 0,
      };
    }

    if (pgDump && writer.db) {
      log("Exporting PostgreSQL bundle (postgres/schema.sql + postgres/data.sql)");
      pgResult = exportPostgresBundle({ sqliteDb: writer.db, outDir });
    }

    const audit = computeAuditSummary(client, auditLogPath);
    if (writer.db) {
      const violations = getFkViolations(writer.db);
      fkViolationsCount = violations.length;
    }

    finalizedManifest = await writer.finalize({
      harvestSummary,
      mediaSummary: mediaResult,
      auditStats: audit,
      pgSummary: pgResult || { skipped: !pgDump },
    });
  } finally {
    if (typeof checkpoint?.close === "function") {
      try { checkpoint.close(); } catch {}
    }
    if (typeof authKeeper?.close === "function") {
      try { authKeeper.close(); } catch {}
    }
  }

  let verifySummary = null;
  if (verify) {
    log(`Verifying exported SQLite database at ${exportSqlitePath}`);
    const verifyDb = createExportDb({ dbPath: exportSqlitePath });
    try {
      const violations = verifyDb.sql.fkCheck();
      if (violations.length > 0) {
        fkViolationsCount = violations.length;
        throw new Error(`Verification failed: ${violations.length} foreign key violation(s) detected`);
      }
      verifySummary = {
        ok: true,
        fkViolations: violations.length,
        tableCount: verifyDb.sql.inspectSchema?.().tableCount ?? null,
        contacts: verifyDb.store.collection("contacts").count?.() ?? verifyDb.store.collection("contacts").all().length,
        opportunities: verifyDb.store.collection("opportunities").count?.() ?? verifyDb.store.collection("opportunities").all().length,
        pipelines: verifyDb.store.collection("pipelines").count?.() ?? verifyDb.store.collection("pipelines").all().length,
        conversations: verifyDb.store.collection("conversations").count?.() ?? verifyDb.store.collection("conversations").all().length,
        workflows: verifyDb.store.collection("workflows").count?.() ?? verifyDb.store.collection("workflows").all().length,
        forms: verifyDb.store.collection("forms").count?.() ?? verifyDb.store.collection("forms").all().length,
        invoices: verifyDb.store.collection("invoices").count?.() ?? verifyDb.store.collection("invoices").all().length,
      };
    } finally {
      await verifyDb.close();
    }
  }

  const audit = computeAuditSummary(client, auditLogPath);
  const finishedAt = new Date().toISOString();
  const durationMs = Date.now() - startedMs;

  const rawFk = finalizedManifest?.sql?.fkViolations;
  const finalFkViolations = Math.max(
    fkViolationsCount,
    Array.isArray(rawFk) ? rawFk.length : Number(rawFk) || 0,
  );

  const manifest = {
    ...(finalizedManifest || {}),
    exporterVersion: EXPORTER_VERSION,
    startedAt,
    finishedAt,
    durationMs,
    locationId,
    companyId,
    baseUrl,
    outputDir: outDir,
    records: {
      total: totalRecords,
      byCollection: recordCounts,
    },
    media: mediaResult,
    audit,
    sql: {
      ...(finalizedManifest?.sql || {}),
      sqlitePath: exportSqlitePath,
      fkViolations: finalFkViolations,
    },
    postgres: pgResult || { skipped: !pgDump },
    verify: verifySummary,
  };

  writeFileSync(join(outDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", { mode: 0o600 });
  return manifest;
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Error: ${err.message}\n`);
    console.error(USAGE);
    process.exit(1);
  }

  if (opts.help) {
    console.log(USAGE);
    process.exit(0);
  }

  try {
    const manifest = await runGhlExport(opts);
    const summary = {
      ok: manifest.audit.mutatingRequests === 0 && manifest.sql.fkViolations === 0,
      locationId: manifest.locationId,
      companyId: manifest.companyId,
      records: manifest.records.byCollection,
      totalRecords: manifest.records.total,
      mediaDownloaded: manifest.media.downloaded,
      mutatingRequests: manifest.audit.mutatingRequests,
      blockedRequests: manifest.audit.blockedCount,
      fkViolations: manifest.sql.fkViolations,
      durationMs: manifest.durationMs,
      outputDir: manifest.outputDir,
    };
    console.log(JSON.stringify(summary, null, 2));
    if (manifest.audit.mutatingRequests > 0 || manifest.sql.fkViolations > 0) {
      process.exit(1);
    }
  } catch (err) {
    console.error(`[ghl-export] FAILED: ${err.message}`);
    process.exit(1);
  }
}

function resolveRealPath(p) {
  try {
    return realpathSync(p);
  } catch {
    return resolve(p);
  }
}

const isCliEntry = Boolean(
  process.argv[1] &&
  pathToFileURL(resolveRealPath(process.argv[1])).href ===
    pathToFileURL(resolveRealPath(fileURLToPath(import.meta.url))).href,
);
if (isCliEntry) {
  await main();
}
