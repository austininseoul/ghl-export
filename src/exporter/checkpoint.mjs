import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

export function createCheckpointStore(dbPath) {
  if (dbPath && dbPath !== ":memory:") {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath || ":memory:");

  if (dbPath && dbPath !== ":memory:") {
    try {
      db.exec("PRAGMA journal_mode = WAL;");
    } catch {
      // Ignore if filesystem does not support WAL
    }
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS _export_checkpoints (
      task_key TEXT PRIMARY KEY,
      domain TEXT NOT NULL,
      resource TEXT NOT NULL,
      status TEXT NOT NULL,
      cursor_json TEXT,
      row_count INTEGER NOT NULL DEFAULT 0,
      error_msg TEXT,
      updated_at TEXT NOT NULL
    )
  `);

  const stmtGet = db.prepare(`
    SELECT task_key, domain, resource, status, cursor_json, row_count, error_msg, updated_at
    FROM _export_checkpoints
    WHERE task_key = ?
  `);

  const stmtMarkRunning = db.prepare(`
    INSERT INTO _export_checkpoints (task_key, domain, resource, status, cursor_json, row_count, error_msg, updated_at)
    VALUES (?, ?, ?, 'running', NULL, 0, NULL, ?)
    ON CONFLICT(task_key) DO UPDATE SET
      domain = excluded.domain,
      resource = excluded.resource,
      status = 'running',
      error_msg = NULL,
      updated_at = excluded.updated_at
  `);

  const stmtSaveCursor = db.prepare(`
    UPDATE _export_checkpoints
    SET cursor_json = ?,
        row_count = COALESCE(?, row_count),
        updated_at = ?
    WHERE task_key = ?
  `);

  const stmtMarkDone = db.prepare(`
    UPDATE _export_checkpoints
    SET status = 'done',
        row_count = COALESCE(?, row_count),
        error_msg = NULL,
        updated_at = ?
    WHERE task_key = ?
  `);

  const stmtMarkForbidden = db.prepare(`
    UPDATE _export_checkpoints
    SET status = 'forbidden',
        error_msg = ?,
        updated_at = ?
    WHERE task_key = ?
  `);

  const stmtMarkError = db.prepare(`
    UPDATE _export_checkpoints
    SET status = 'error',
        error_msg = ?,
        updated_at = ?
    WHERE task_key = ?
  `);

  const stmtAll = db.prepare(`
    SELECT task_key, domain, resource, status, cursor_json, row_count, error_msg, updated_at
    FROM _export_checkpoints
    ORDER BY task_key ASC
  `);

  function hydrateRow(row) {
    if (!row) return null;
    let cursor = null;
    if (row.cursor_json) {
      try {
        cursor = JSON.parse(row.cursor_json);
      } catch {
        cursor = null;
      }
    }
    return {
      ...row,
      cursor,
    };
  }

  function nowIso() {
    return new Date().toISOString();
  }

  return {
    get(taskKey) {
      return hydrateRow(stmtGet.get(String(taskKey)));
    },

    markRunning(taskKey, domain, resource) {
      stmtMarkRunning.run(String(taskKey), String(domain), String(resource), nowIso());
    },

    saveCursor(taskKey, cursor, rowCount) {
      const cursorJson = cursor === undefined || cursor === null ? null : JSON.stringify(cursor);
      const count = typeof rowCount === "number" ? rowCount : null;
      stmtSaveCursor.run(cursorJson, count, nowIso(), String(taskKey));
    },

    markDone(taskKey, rowCount) {
      const count = typeof rowCount === "number" ? rowCount : null;
      stmtMarkDone.run(count, nowIso(), String(taskKey));
    },

    markForbidden(taskKey, reason) {
      const msg = reason === undefined || reason === null ? "" : String(reason);
      stmtMarkForbidden.run(msg, nowIso(), String(taskKey));
    },

    markError(taskKey, errMsg) {
      const msg = errMsg instanceof Error ? errMsg.message : String(errMsg ?? "");
      stmtMarkError.run(msg, nowIso(), String(taskKey));
    },

    isDone(taskKey) {
      const row = stmtGet.get(String(taskKey));
      return Boolean(row && row.status === "done");
    },

    summary() {
      const rows = stmtAll.all().map(hydrateRow);
      const byStatus = {};
      let totalRows = 0;
      for (const row of rows) {
        byStatus[row.status] = (byStatus[row.status] || 0) + 1;
        totalRows += Number(row.row_count || 0);
      }
      return {
        total: rows.length,
        done: byStatus.done || 0,
        running: byStatus.running || 0,
        forbidden: byStatus.forbidden || 0,
        error: byStatus.error || 0,
        totalRows,
        byStatus,
        tasks: rows,
      };
    },

    close() {
      db.close();
    },
  };
}
