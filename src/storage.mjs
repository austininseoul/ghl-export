import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { backfillFromStore, installSqlBridge } from "./sql/bridge.mjs";
import { runMigrations } from "./sql/migrator.mjs";
import { createSqlQueries } from "./sql/queries.mjs";

export const ALL_GHL_SCOPES = [
  "calendars.readonly", "calendars.write",
  "calendars/events.readonly", "calendars/events.write",
  "calendars/groups.readonly", "calendars/groups.write",
  "contacts.readonly", "contacts.write",
  "conversations.readonly", "conversations.write",
  "conversations/message.readonly", "conversations/message.write",
  "emails/templates.readonly", "emails/templates.write",
  "forms.readonly", "forms.write",
  "locations.readonly", "locations.write",
  "locations/customFields.readonly", "locations/customFields.write",
  "locations/customValues.readonly", "locations/customValues.write",
  "locations/tags.readonly", "locations/tags.write",
  "opportunities.readonly", "opportunities.write",
  "surveys.readonly", "surveys.write",
  "users.readonly", "users.write",
  "workflows.readonly", "workflows.write",
  "*",
];

const B62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const SAFE_COLLECTION = /^[a-z][a-z0-9_]{0,63}$/;

export function hex(bytes = 16) {
  return randomBytes(bytes).toString("hex");
}

export function base62(len = 20) {
  const b = randomBytes(len);
  let s = "";
  for (let i = 0; i < len; i++) s += B62[b[i] % 62];
  return s;
}

export function uuid() {
  return randomUUID();
}

export const pitToken = () => `pit-${uuid()}`;
export const agencyToken = () => `agency-${uuid()}`;

export class Store {
  constructor(path) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.path = path;
    this.db = new DatabaseSync(path);
    if (path !== ":memory:") this.db.exec("PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;");
    this.db.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT NOT NULL)");
    this._collections = new Map();
  }

  collection(name) {
    if (!SAFE_COLLECTION.test(name)) throw new Error(`bad collection name: ${name}`);
    let c = this._collections.get(name);
    if (!c) {
      c = new Collection(this.db, name);
      this._collections.set(name, c);
    }
    return c;
  }

  tables() {
    return this.db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'doc_%' ORDER BY name")
      .all()
      .map((r) => r.name.slice(4));
  }

  kvGet(k) {
    const r = this.db.prepare("SELECT v FROM kv WHERE k = ?").get(k);
    return r ? JSON.parse(r.v) : undefined;
  }

  kvSet(k, v) {
    this.db.prepare("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").run(k, JSON.stringify(v));
  }

  kvDel(k) {
    this.db.prepare("DELETE FROM kv WHERE k = ?").run(k);
  }

  counter(name) {
    const n = (this.kvGet(`counter:${name}`) ?? 0) + 1;
    this.kvSet(`counter:${name}`, n);
    return n;
  }

  reset({ keep = [], keepKvPrefixes = [] } = {}) {
    const keepSet = new Set(keep);
    for (const name of this.tables()) {
      if (keepSet.has(name)) continue;
      this.db.exec(`DELETE FROM doc_${name}`);
    }
    const rows = this.db.prepare("SELECT k FROM kv").all();
    for (const { k } of rows) {
      if (!keepKvPrefixes.some((p) => k.startsWith(p))) this.kvDel(k);
    }
  }

  close() {
    this.db.close();
  }
}

export class Collection {
  constructor(db, name) {
    this.db = db;
    this.name = name;
    this.table = `doc_${name}`;
    db.exec(
      `CREATE TABLE IF NOT EXISTS ${this.table} (id TEXT PRIMARY KEY, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
    );
    this._insert = db.prepare(`INSERT INTO ${this.table} (id, data, created_at, updated_at) VALUES (?, ?, ?, ?)`);
    this._upsert = db.prepare(
      `INSERT INTO ${this.table} (id, data, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    );
    this._get = db.prepare(`SELECT data FROM ${this.table} WHERE id = ?`);
    this._del = db.prepare(`DELETE FROM ${this.table} WHERE id = ?`);
    this._count = db.prepare(`SELECT COUNT(*) AS n FROM ${this.table}`);
    this._allAsc = db.prepare(`SELECT data FROM ${this.table} ORDER BY created_at ASC, rowid ASC LIMIT ? OFFSET ?`);
    this._allDesc = db.prepare(`SELECT data FROM ${this.table} ORDER BY created_at DESC, rowid DESC LIMIT ? OFFSET ?`);
  }

  insert(doc, now = Date.now()) {
    const id = doc.id ?? uuid();
    const full = { ...doc, id };
    this._insert.run(id, JSON.stringify(full), now, now);
    return full;
  }

  put(doc, now = Date.now()) {
    const id = doc.id ?? uuid();
    const full = { ...doc, id };
    this._upsert.run(id, JSON.stringify(full), now, now);
    return full;
  }

  get(id) {
    const r = this._get.get(String(id));
    return r ? JSON.parse(r.data) : null;
  }

  has(id) {
    return this._get.get(String(id)) !== undefined;
  }

  patch(id, partial, now = Date.now()) {
    const cur = this.get(id);
    if (!cur) return null;
    const next = { ...cur, ...partial, id: cur.id };
    this.db.prepare(`UPDATE ${this.table} SET data = ?, updated_at = ? WHERE id = ?`).run(JSON.stringify(next), now, String(id));
    return next;
  }

  remove(id) {
    return this._del.run(String(id)).changes > 0;
  }

  count() {
    return this._count.get().n;
  }

  all({ limit = 100000, offset = 0, order = "asc" } = {}) {
    const stmt = order === "desc" ? this._allDesc : this._allAsc;
    return stmt.all(limit, offset).map((r) => JSON.parse(r.data));
  }

  find(pred, { limit = Infinity, order = "asc" } = {}) {
    const out = [];
    for (const doc of this.all({ order })) {
      if (pred(doc)) {
        out.push(doc);
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  findOne(pred) {
    return this.find(pred, { limit: 1 })[0] ?? null;
  }

  clear() {
    this.db.exec(`DELETE FROM ${this.table}`);
  }
}

export class Auth {
  constructor(storeOrCtx) {
    this.store = storeOrCtx?.store ?? storeOrCtx;
    this.principals = this.store.collection("principals");
    this.credentials = this.store.collection("credentials");
    this.secretFormats = {};
  }

  createPrincipal({ id, kind = "account", name = "", meta = {}, parentId = null }) {
    return this.principals.insert({ id: id ?? uuid(), kind, name, meta, parentId, createdAt: Date.now() });
  }

  getPrincipal(id) {
    return this.principals.get(id);
  }

  listPrincipals({ kind, parentId } = {}) {
    return this.principals.find((p) => (!kind || p.kind === kind) && (!parentId || p.parentId === parentId));
  }

  patchPrincipal(id, partial) {
    return this.principals.patch(id, partial);
  }

  secretFormat(type, fn) {
    this.secretFormats[type] = fn;
  }

  mint({ principalId, type, secret, publicId, scopes = [], meta = {}, ttlSec, label = "" }) {
    if (!principalId || !this.principals.get(principalId)) {
      throw new Error(`principal not found: ${principalId}`);
    }
    if (!type) {
      throw new Error("credential type is required");
    }
    const value = secret ?? (this.secretFormats[type] ? this.secretFormats[type]() : `${type}_${base62(32)}`);
    if (this.find(type, value)) {
      throw new Error(`a ${type} credential with that secret already exists`);
    }
    const now = Date.now();
    const cred = this.credentials.insert({
      id: `cred_${hex(8)}`,
      principalId,
      type,
      secret: value,
      publicId: publicId ?? null,
      scopes,
      meta,
      label,
      createdAt: now,
      expiresAt: ttlSec ? now + ttlSec * 1000 : null,
      revokedAt: null,
      lastUsedAt: null,
    });
    this.store.kvSet(`cred:${type}:${value}`, cred.id);
    if (publicId) this.store.kvSet(`credpub:${type}:${publicId}`, cred.id);
    return cred;
  }

  find(type, secret) {
    if (secret === null || secret === undefined || secret === "") return null;
    const id = this.store.kvGet(`cred:${type}:${secret}`);
    return id ? this.credentials.get(id) : null;
  }
}

export function createExportDb({ dbPath, memory = false } = {}) {
  const path = memory || !dbPath ? ":memory:" : dbPath;
  const store = new Store(path);
  const auth = new Auth(store);
  auth.secretFormat("pit", pitToken);
  auth.secretFormat("agency", agencyToken);

  const ctx = {
    store,
    auth,
    db: store.db,
    sql: null,
    async close() {
      store.close();
    },
  };

  runMigrations(store.db);
  installSqlBridge(ctx);
  backfillFromStore(ctx);
  ctx.sql = createSqlQueries(store.db);

  return ctx;
}
