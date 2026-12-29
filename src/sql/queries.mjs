import { getAppliedMigrations } from "./migrator.mjs";

const DEFAULT_COMPANY_ID = "cmp_cook_demo";
const DEFAULT_LOCATION_ID = "loc_mock_1";

function safeQuoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function toFtsMatchQuery(raw) {
  const input = String(raw ?? "").trim();
  if (!input) return "";
  const tokens = input
    .split(/[^\p{L}\p{N}_]+/u)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length === 0) return "";
  return tokens.map((t) => `"${t}"*`).join(" ");
}

function safeJsonString(value, fallback = "{}") {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value ?? JSON.parse(fallback));
  } catch {
    return fallback;
  }
}

function parseJson(raw, fallback = {}) {
  if (raw && typeof raw === "object") return raw;
  try {
    return JSON.parse(raw || "null") ?? fallback;
  } catch {
    return fallback;
  }
}

export function createSqlQueries(db) {
  const ensureCompanyStmt = db.prepare(`
    INSERT OR IGNORE INTO companies (id, name, created_at, updated_at)
    VALUES (?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `);
  const ensureLocationStmt = db.prepare(`
    INSERT OR IGNORE INTO locations (id, company_id, name, created_at, updated_at)
    VALUES (?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
  `);

  const kpiOneStmt = db.prepare("SELECT * FROM v_location_kpis WHERE location_id = ?");
  const kpiAllStmt = db.prepare("SELECT * FROM v_location_kpis ORDER BY location_name ASC");

  const pipeByLocAndIdStmt = db.prepare(
    "SELECT * FROM v_pipeline_summary WHERE location_id = ? AND pipeline_id = ? ORDER BY stage_position ASC",
  );
  const pipeByLocStmt = db.prepare(
    "SELECT * FROM v_pipeline_summary WHERE location_id = ? ORDER BY pipeline_id ASC, stage_position ASC",
  );
  const pipeAllStmt = db.prepare(
    "SELECT * FROM v_pipeline_summary ORDER BY location_id ASC, pipeline_id ASC, stage_position ASC",
  );

  const contact360Stmt = db.prepare("SELECT * FROM v_contact_360 WHERE contact_id = ?");
  const invoiceSummaryOneStmt = db.prepare("SELECT * FROM v_invoice_summary WHERE location_id = ?");
  const invoiceSummaryAllStmt = db.prepare("SELECT * FROM v_invoice_summary ORDER BY location_id ASC");

  const mrrByCompanyStmt = db.prepare(
    "SELECT * FROM v_agency_mrr_rollup WHERE company_id = ? ORDER BY location_name ASC",
  );
  const mrrAllStmt = db.prepare(
    "SELECT * FROM v_agency_mrr_rollup ORDER BY company_id ASC, location_name ASC",
  );

  const ftsByLocStmt = db.prepare(`
    SELECT c.*, bm25(contacts_fts) AS rank
    FROM contacts_fts
    INNER JOIN contacts c ON c.id = contacts_fts.contact_id
    WHERE contacts_fts MATCH ? AND contacts_fts.location_id = ?
    ORDER BY rank
    LIMIT ?
  `);
  const ftsAllStmt = db.prepare(`
    SELECT c.*, bm25(contacts_fts) AS rank
    FROM contacts_fts
    INNER JOIN contacts c ON c.id = contacts_fts.contact_id
    WHERE contacts_fts MATCH ?
    ORDER BY rank
    LIMIT ?
  `);

  const upsertCatalogStmt = db.prepare(`
    INSERT INTO catalog_resources (
      id, company_id, location_id, resource_type, external_id, name, status, payload_json, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      company_id = excluded.company_id,
      location_id = excluded.location_id,
      resource_type = excluded.resource_type,
      external_id = excluded.external_id,
      name = excluded.name,
      status = excluded.status,
      payload_json = excluded.payload_json,
      updated_at = excluded.updated_at
  `);
  const getCatalogStmt = db.prepare("SELECT * FROM catalog_resources WHERE id = ?");
  const delCatalogStmt = db.prepare("DELETE FROM catalog_resources WHERE id = ?");

  function formatCatalogRow(row) {
    if (!row) return null;
    return {
      ...row,
      payload: parseJson(row.payload_json, {}),
    };
  }

  return {
    getLocationKpis(locationId) {
      if (locationId) return kpiOneStmt.get(String(locationId)) ?? null;
      return kpiAllStmt.all();
    },

    getPipelineSummary(locationId, pipelineId) {
      if (locationId && pipelineId && pipelineId !== "all") {
        return pipeByLocAndIdStmt.all(String(locationId), String(pipelineId));
      }
      if (locationId) {
        return pipeByLocStmt.all(String(locationId));
      }
      return pipeAllStmt.all();
    },

    getContact360(contactId) {
      if (!contactId) return null;
      return contact360Stmt.get(String(contactId)) ?? null;
    },

    getInvoiceSummary(locationId) {
      if (locationId) return invoiceSummaryOneStmt.get(String(locationId)) ?? null;
      return invoiceSummaryAllStmt.all();
    },

    getAgencyMrrRollup(companyId) {
      if (companyId) return mrrByCompanyStmt.all(String(companyId));
      return mrrAllStmt.all();
    },

    searchContactsFts(locationId, query, limit = 50) {
      const matchQuery = toFtsMatchQuery(query);
      if (!matchQuery) return [];
      const capped = Math.max(1, Math.min(Number(limit) || 50, 500));
      const rows = locationId
        ? ftsByLocStmt.all(matchQuery, String(locationId), capped)
        : ftsAllStmt.all(matchQuery, capped);
      return rows.map((row) => ({
        ...row,
        payload: parseJson(row.payload_json, {}),
      }));
    },

    queryContactsByLocation(locationId, { email, phone, tag, limit = 100, offset = 0 } = {}) {
      const params = [String(locationId)];
      const clauses = ["c.location_id = ?"];
      let joinSql = "";

      if (tag) {
        joinSql = `
          INNER JOIN contact_tags ct ON ct.contact_id = c.id
          INNER JOIN tags t ON t.id = ct.tag_id
        `;
        clauses.push("LOWER(t.name) = LOWER(?)");
        params.push(String(tag).trim());
      }
      if (email) {
        clauses.push("LOWER(c.email) = LOWER(?)");
        params.push(String(email).trim());
      }
      if (phone) {
        clauses.push("c.phone = ?");
        params.push(String(phone).trim());
      }

      const capped = Math.max(1, Math.min(Number(limit) || 100, 1000));
      const skip = Math.max(0, Number(offset) || 0);

      const sql = `
        SELECT DISTINCT c.*
        FROM contacts c
        ${joinSql}
        WHERE ${clauses.join(" AND ")}
        ORDER BY c.created_at ASC
        LIMIT ? OFFSET ?
      `;
      return db.prepare(sql).all(...params, capped, skip).map((row) => ({
        ...row,
        payload: parseJson(row.payload_json, {}),
      }));
    },

    upsertCatalogResource(row = {}) {
      const id = String(row.id || `cat_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`);
      const companyId = row.companyId ?? row.company_id ?? DEFAULT_COMPANY_ID;
      const locationId = String(row.locationId ?? row.location_id ?? DEFAULT_LOCATION_ID);
      const resourceType = String(row.resourceType ?? row.resource_type ?? "generic");
      const externalId = row.externalId ?? row.external_id ?? null;
      const name = String(row.name ?? "");
      const status = String(row.status ?? "active");
      const now = new Date().toISOString();
      const createdAt = String(row.createdAt ?? row.created_at ?? now);
      const updatedAt = String(row.updatedAt ?? row.updated_at ?? now);
      const payloadJson = safeJsonString(row.payload_json ?? row.payload ?? row);

      if (companyId) {
        ensureCompanyStmt.run(String(companyId), String(companyId));
      }
      ensureLocationStmt.run(locationId, String(companyId || DEFAULT_COMPANY_ID), locationId);

      upsertCatalogStmt.run(
        id,
        companyId ? String(companyId) : null,
        locationId,
        resourceType,
        externalId ? String(externalId) : null,
        name,
        status,
        payloadJson,
        createdAt,
        updatedAt,
      );
      return formatCatalogRow(getCatalogStmt.get(id));
    },

    queryCatalogResources({ resourceType, locationId, companyId, q, limit = 100, offset = 0 } = {}) {
      const clauses = [];
      const params = [];

      if (resourceType) {
        clauses.push("resource_type = ?");
        params.push(String(resourceType));
      }
      if (locationId) {
        clauses.push("location_id = ?");
        params.push(String(locationId));
      }
      if (companyId) {
        clauses.push("company_id = ?");
        params.push(String(companyId));
      }
      if (q) {
        clauses.push("(LOWER(name) LIKE LOWER(?) OR LOWER(payload_json) LIKE LOWER(?))");
        const needle = `%${String(q).trim()}%`;
        params.push(needle, needle);
      }

      const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
      const capped = Math.max(1, Math.min(Number(limit) || 100, 1000));
      const skip = Math.max(0, Number(offset) || 0);

      const rows = db
        .prepare(`SELECT * FROM catalog_resources ${where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`)
        .all(...params, capped, skip)
        .map(formatCatalogRow);

      const total = db
        .prepare(`SELECT COUNT(*) AS n FROM catalog_resources ${where}`)
        .get(...params)?.n ?? 0;

      return { items: rows, total, limit: capped, offset: skip };
    },

    getCatalogResource(id) {
      if (!id) return null;
      return formatCatalogRow(getCatalogStmt.get(String(id)));
    },

    deleteCatalogResource(id) {
      if (!id) return { deleted: false, id: null };
      const res = delCatalogStmt.run(String(id));
      return { deleted: res.changes > 0, id: String(id) };
    },

    fkCheck() {
      return db.prepare("PRAGMA foreign_key_check").all();
    },

    inspectSchema() {
      const tableRows = db
        .prepare(`
          SELECT name, sql
          FROM sqlite_master
          WHERE type = 'table' AND name NOT LIKE 'sqlite_%'
          ORDER BY name ASC
        `)
        .all();
      const indexRows = db
        .prepare(`
          SELECT name, tbl_name
          FROM sqlite_master
          WHERE type = 'index' AND name NOT LIKE 'sqlite_%'
          ORDER BY name ASC
        `)
        .all();
      const viewRows = db
        .prepare(`
          SELECT name
          FROM sqlite_master
          WHERE type = 'view'
          ORDER BY name ASC
        `)
        .all();

      const tables = tableRows.map((row) => {
        const qName = safeQuoteIdent(row.name);
        let columns = [];
        let foreignKeys = [];
        let rowCount = 0;
        try {
          columns = db.prepare(`PRAGMA table_info(${qName})`).all();
        } catch {
          columns = [];
        }
        try {
          foreignKeys = db.prepare(`PRAGMA foreign_key_list(${qName})`).all();
        } catch {
          foreignKeys = [];
        }
        try {
          rowCount = db.prepare(`SELECT COUNT(*) AS n FROM ${qName}`).get()?.n ?? 0;
        } catch {
          rowCount = 0;
        }
        return {
          name: row.name,
          isVirtual: /^CREATE VIRTUAL TABLE/i.test(row.sql || ""),
          columnCount: columns.length,
          fkCount: foreignKeys.length,
          rowCount,
          columns: columns.map((c) => ({
            name: c.name,
            type: c.type,
            notNull: c.notnull === 1,
            pk: c.pk > 0,
            defaultValue: c.dflt_value,
          })),
          foreignKeys: foreignKeys.map((fk) => ({
            from: fk.from,
            table: fk.table,
            to: fk.to,
            onDelete: fk.on_delete,
          })),
        };
      });

      const fkRow = db.prepare("PRAGMA foreign_keys").get();
      return {
        foreignKeysEnabled: fkRow?.foreign_keys === 1,
        tableCount: tableRows.length,
        indexCount: indexRows.length,
        viewCount: viewRows.length,
        views: viewRows.map((v) => v.name),
        indexes: indexRows.map((i) => ({ name: i.name, table: i.tbl_name })),
        migrations: getAppliedMigrations(db),
        tables,
      };
    },

    explainCoreQueries() {
      const specs = [
        {
          name: "contacts_by_location_email",
          sql: "SELECT * FROM contacts WHERE location_id = ? AND email = ?",
          params: [DEFAULT_LOCATION_ID, "marie@example.test"],
        },
        {
          name: "opportunities_by_location_pipeline_stage",
          sql: "SELECT * FROM opportunities WHERE location_id = ? AND pipeline_id = ? AND pipeline_stage_id = ?",
          params: [DEFAULT_LOCATION_ID, "pipe_1", "stage_new"],
        },
        {
          name: "messages_by_conversation_created_at",
          sql: "SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC",
          params: ["conv_sb_1"],
        },
        {
          name: "appointments_by_location_calendar_start_time",
          sql: "SELECT * FROM appointments WHERE location_id = ? AND calendar_id = ? AND start_time >= ?",
          params: [DEFAULT_LOCATION_ID, "cal_1", "2026-01-01T00:00:00.000Z"],
        },
        {
          name: "invoices_by_location_status",
          sql: "SELECT * FROM invoices WHERE location_id = ? AND status = ?",
          params: [DEFAULT_LOCATION_ID, "paid"],
        },
        {
          name: "catalog_resources_by_type_location",
          sql: "SELECT * FROM catalog_resources WHERE resource_type = ? AND location_id = ? ORDER BY updated_at DESC",
          params: ["generic", DEFAULT_LOCATION_ID],
        },
      ];

      return specs.map(({ name, sql, params }) => {
        const plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...params);
        const details = plan.map((p) => p.detail).join(" | ");
        const usesIndex = /USING (?:COVERING )?INDEX/i.test(details) && !/\bSCAN\s+\w+\b(?!.*USING)/i.test(details);
        return { name, sql, plan, details, usesIndex };
      });
    },
  };
}
