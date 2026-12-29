import { appendFileSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ALL_GHL_SCOPES, createExportDb } from "../storage.mjs";
import { EXPORTER_VERSION, normalizeExportedId } from "./contract.mjs";

const COMPANY_LEVEL_COLLECTIONS = new Set([
  "companies",
  "company_meta",
  "snapshots",
  "saas_plans",
  "agency_settings",
  "marketplace_apps",
]);

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function tableExists(db, tableName) {
  return Boolean(
    db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(tableName),
  );
}

function toLookupMap(urlToLocal) {
  if (urlToLocal instanceof Map) return urlToLocal;
  const map = new Map();
  if (urlToLocal && typeof urlToLocal === "object") {
    for (const [k, v] of Object.entries(urlToLocal)) {
      if (k && v) map.set(k, v);
    }
  }
  return map;
}

function atomicWriteJson(filePath, value) {
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  writeFileSync(tmpPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  renameSync(tmpPath, filePath);
}

function safeParseJson(raw) {
  if (raw && typeof raw === "object") return raw;
  try {
    return JSON.parse(raw || "{}");
  } catch {
    return {};
  }
}

export function createExportWriter({ outDir, locationId, companyId }) {
  if (!outDir) {
    throw new Error("createExportWriter requires outDir");
  }
  if (!locationId) {
    throw new Error("createExportWriter requires locationId");
  }

  mkdirSync(outDir, { recursive: true });
  const rawDir = join(outDir, "raw");
  mkdirSync(rawDir, { recursive: true });

  const dbPath = join(outDir, "export.sqlite");
  const storage = createExportDb({ dbPath });

  const resolvedCompanyId = companyId || `cmp_${locationId}`;
  let lastLocationMeta = null;
  let closed = false;

  function ensurePrincipals(meta = null) {
    const compExisting = storage.auth.getPrincipal(resolvedCompanyId);
    if (!compExisting) {
      storage.auth.createPrincipal({
        id: resolvedCompanyId,
        kind: "company",
        name: meta?.companyName || meta?.agencyName || "Exported Company",
        meta: { companyId: resolvedCompanyId },
      });
    }

    const locExisting = storage.auth.getPrincipal(locationId);
    const mergedMeta = {
      ...(locExisting?.meta || {}),
      ...(meta && typeof meta === "object" ? meta : {}),
      companyId: resolvedCompanyId,
      locationId,
    };

    if (!locExisting) {
      storage.auth.createPrincipal({
        id: locationId,
        kind: "location",
        parentId: resolvedCompanyId,
        name: meta?.name || "Exported Workspace",
        meta: mergedMeta,
      });
    } else if (meta && typeof meta === "object") {
      storage.auth.patchPrincipal(locationId, {
        parentId: locExisting.parentId || resolvedCompanyId,
        name: meta.name || locExisting.name || "Exported Workspace",
        meta: mergedMeta,
      });
    }

    let uiPit = storage.store.kvGet(`ui_pit:${locationId}`);
    if (!uiPit) {
      const minted = storage.auth.mint({
        type: "pit",
        principalId: locationId,
        scopes: ALL_GHL_SCOPES,
        label: "Offline Export UI PIT",
      });
      uiPit = minted.secret;
      storage.store.kvSet(`ui_pit:${locationId}`, uiPit);
    }
    storage.store.kvSet("ui_default_location", locationId);
  }

  function writeRecord(collection, doc) {
    if (!collection || typeof collection !== "string") {
      throw new Error("writeRecord requires a collection name");
    }
    if (!doc || typeof doc !== "object") {
      return null;
    }

    const fallbackPrefix = collection.slice(0, 4) || "exp";
    const id = normalizeExportedId(doc, fallbackPrefix);
    const normalized = { ...doc, id };

    if (!COMPANY_LEVEL_COLLECTIONS.has(collection) && !normalized.locationId && locationId) {
      normalized.locationId = locationId;
    }
    if (!normalized.companyId && resolvedCompanyId) {
      normalized.companyId = resolvedCompanyId;
    }

    if (collection === "location_meta") {
      lastLocationMeta = normalized;
      ensurePrincipals(normalized);
    }

    const stored = storage.store.collection(collection).put(normalized);

    const rawFile = join(rawDir, `${collection}.jsonl`);
    appendFileSync(rawFile, `${JSON.stringify(doc)}\n`, "utf8");

    return stored;
  }

  function attachLocalMedia(urlToLocal) {
    const map = toLookupMap(urlToLocal);
    if (map.size === 0) {
      return { mediaFilesUpdated: 0, messagesUpdated: 0, callMediaUpdated: 0 };
    }

    const db = storage.store.db;
    let mediaFilesUpdated = 0;
    let messagesUpdated = 0;
    let callMediaUpdated = 0;

    // 1. Update media_files (relational payload_json + doc_media_files)
    if (tableExists(db, "media_files")) {
      const mediaCol = storage.store.collection("media_files");
      const updateMediaStmt = db.prepare("UPDATE media_files SET payload_json = ? WHERE id = ?");
      const rows = db.prepare("SELECT id, url, payload_json FROM media_files").all();
      for (const row of rows) {
        const payload = safeParseJson(row.payload_json);
        const url = row.url || payload.url || payload.src;
        const localPath = url ? map.get(url) : undefined;
        if (!localPath) continue;
        payload.localPath = localPath;
        updateMediaStmt.run(JSON.stringify(payload), row.id);
        if (mediaCol.has(row.id)) {
          mediaCol.patch(row.id, { localPath });
        }
        mediaFilesUpdated += 1;
      }
    }

    // 2. Update messages (localAttachments / localRecordingPath)
    if (tableExists(db, "messages")) {
      const msgCol = storage.store.collection("messages");
      const updateMsgStmt = db.prepare("UPDATE messages SET payload_json = ? WHERE id = ?");
      const rows = db.prepare("SELECT id, payload_json FROM messages").all();
      for (const row of rows) {
        const payload = safeParseJson(row.payload_json);
        let changed = false;

        const localAttachments = Array.isArray(payload.localAttachments)
          ? [...payload.localAttachments]
          : [];
        const candidates = [];
        if (Array.isArray(payload.attachments)) candidates.push(...payload.attachments);
        if (Array.isArray(payload.mediaUrls)) candidates.push(...payload.mediaUrls);

        for (const att of candidates) {
          const attUrl = typeof att === "string" ? att : (att?.url || att?.src || att?.mediaUrl);
          if (!attUrl) continue;
          const localPath = map.get(attUrl);
          if (localPath && !localAttachments.includes(localPath)) {
            localAttachments.push(localPath);
            changed = true;
          }
        }

        const recUrl =
          payload.recordingUrl ||
          payload.audioUrl ||
          payload.voicemailUrl ||
          payload.callRecordingUrl;
        const localRecordingPath = recUrl ? map.get(recUrl) : undefined;
        if (localRecordingPath && payload.localRecordingPath !== localRecordingPath) {
          payload.localRecordingPath = localRecordingPath;
          changed = true;
        }

        if (localAttachments.length > 0 && changed) {
          payload.localAttachments = localAttachments;
        }

        if (changed) {
          updateMsgStmt.run(JSON.stringify(payload), row.id);
          if (msgCol.has(row.id)) {
            const patch = {};
            if (localAttachments.length > 0) patch.localAttachments = localAttachments;
            if (localRecordingPath) patch.localRecordingPath = localRecordingPath;
            msgCol.patch(row.id, patch);
          }
          messagesUpdated += 1;
        }
      }
    }

    // 3. Update call_media (if table exists in schema)
    if (tableExists(db, "call_media")) {
      const callCol = storage.store.collection("call_media");
      const updateCallStmt = db.prepare("UPDATE call_media SET payload_json = ? WHERE id = ?");
      const rows = db.prepare("SELECT * FROM call_media").all();
      for (const row of rows) {
        const payload = safeParseJson(row.payload_json);
        const url =
          row.url ||
          row.recording_url ||
          payload.url ||
          payload.recordingUrl ||
          payload.audioUrl;
        const localPath = url ? map.get(url) : undefined;
        if (!localPath) continue;
        payload.localPath = localPath;
        updateCallStmt.run(JSON.stringify(payload), row.id);
        if (callCol.has(row.id)) {
          callCol.patch(row.id, { localPath, localRecordingPath: localPath });
        }
        callMediaUpdated += 1;
      }
    } else if (tableExists(db, "doc_call_media")) {
      const callCol = storage.store.collection("call_media");
      for (const doc of callCol.all()) {
        const url = doc.url || doc.recordingUrl || doc.audioUrl;
        const localPath = url ? map.get(url) : undefined;
        if (!localPath) continue;
        callCol.patch(doc.id, { localPath, localRecordingPath: localPath });
        callMediaUpdated += 1;
      }
    }

    return { mediaFilesUpdated, messagesUpdated, callMediaUpdated };
  }

  async function finalize({
    harvestSummary = null,
    mediaSummary = null,
    auditStats = null,
    pgSummary = null,
  } = {}) {
    ensurePrincipals(lastLocationMeta);

    const fkViolations = storage.sql.fkCheck();
    const schema = storage.sql.inspectSchema();
    const explainPlans = storage.sql.explainCoreQueries();

    const rowCounts = {};
    for (const table of schema.tables) {
      if (
        table.isVirtual ||
        table.name.startsWith("doc_") ||
        table.name.startsWith("sqlite_") ||
        table.name === "kv"
      ) {
        continue;
      }
      const qName = quoteIdent(table.name);
      const count = storage.store.db.prepare(`SELECT COUNT(*) AS n FROM ${qName}`).get()?.n ?? 0;
      if (count > 0) {
        rowCounts[table.name] = count;
      }
    }

    const manifest = {
      version: EXPORTER_VERSION,
      exportedAt: new Date().toISOString(),
      locationId,
      companyId: resolvedCompanyId,
      audit: auditStats,
      sql: {
        tableCount: schema.tableCount,
        indexCount: schema.indexCount,
        viewCount: schema.viewCount,
        fkViolations,
        rowCounts,
        explainPlans,
      },
      harvest: harvestSummary,
      media: mediaSummary,
      postgres: pgSummary,
    };

    atomicWriteJson(join(outDir, "manifest.json"), manifest);

    if (!closed) {
      closed = true;
      try {
        await storage.close();
      } catch {
        try {
          storage.store.close();
        } catch {
          // Ignore close error if already closed.
        }
      }
    }

    return manifest;
  }

  return {
    storage,
    store: storage.store,
    db: storage.db,
    dbPath,
    rawDir,
    writeRecord,
    attachLocalMedia,
    finalize,
  };
}
