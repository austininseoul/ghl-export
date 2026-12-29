import { normalizeExportedId } from "../contract.mjs";

const OPTIONAL_STATUSES = new Set([400, 401, 403, 404, 422]);
const MAX_PAGES = 500;
const DETAIL_CONCURRENCY = 8;

function getStatus(err) {
  const s = err?.status ?? err?.statusCode ?? err?.response?.status ?? null;
  return typeof s === "number" ? s : null;
}

function logMsg(log, level, message) {
  if (!log) return;
  if (typeof log === "function") log(`[crm:${level}] ${message}`);
  else if (typeof log[level] === "function") log[level](`[crm] ${message}`);
  else if (typeof log.info === "function") log.info(`[crm:${level}] ${message}`);
}

function qs(params) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params || {})) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : "";
}

function extractArray(res, keys = []) {
  if (Array.isArray(res)) return res;
  if (!res || typeof res !== "object") return [];
  for (const k of keys) {
    if (Array.isArray(res[k])) return res[k];
  }
  if (res.data && typeof res.data === "object") {
    if (Array.isArray(res.data)) return res.data;
    for (const k of keys) {
      if (Array.isArray(res.data[k])) return res.data[k];
    }
  }
  for (const v of Object.values(res)) {
    if (Array.isArray(v)) return v;
  }
  return [];
}

function extractMeta(res) {
  if (!res || typeof res !== "object") return {};
  if (res.meta && typeof res.meta === "object") return res.meta;
  if (res.data?.meta && typeof res.data.meta === "object") return res.data.meta;
  return {};
}

async function runPool(items, concurrency, fn) {
  let idx = 0;
  const workerCount = Math.min(Math.max(1, concurrency), items.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (idx < items.length) {
      const current = idx++;
      await fn(items[current], current);
    }
  });
  await Promise.all(workers);
}

function isHttpUrl(val) {
  return typeof val === "string" && /^https?:\/\//i.test(val.trim());
}

export async function harvestCrm({
  client,
  locationId,
  checkpoint,
  emitRecord,
  emitMedia,
  log,
}) {
  const counts = {};
  const forbiddenEndpoints = [];
  const errors = [];
  let mediaQueued = 0;
  const seen = new Map();

  function recordSeen(collection, id) {
    if (!seen.has(collection)) seen.set(collection, new Set());
    const set = seen.get(collection);
    if (set.has(id)) return false;
    set.add(id);
    return true;
  }

  async function emit(collection, doc) {
    if (!doc || typeof doc !== "object") return null;
    const id = normalizeExportedId(doc, collection);
    if (!recordSeen(collection, id)) return id;
    const out = doc.id ? doc : { ...doc, id };
    await emitRecord?.(collection, out);
    counts[collection] = (counts[collection] || 0) + 1;
    return id;
  }

  async function queueMedia(payload) {
    if (!payload?.url || !isHttpUrl(payload.url)) return;
    await emitMedia?.(payload);
    mediaQueued += 1;
  }

  async function safeGet(taskKey, path) {
    try {
      return { ok: true, data: await client.get(path) };
    } catch (err) {
      const status = getStatus(err);
      if (OPTIONAL_STATUSES.has(status)) {
        checkpoint?.markForbidden?.(taskKey, status);
        forbiddenEndpoints.push({ taskKey, status });
        logMsg(log, "warn", `${taskKey} -> HTTP ${status} (skipped)`);
        return { ok: false, status, forbidden: true };
      }
      errors.push({ taskKey, status, message: err?.message || String(err) });
      logMsg(log, "error", `${taskKey} failed: ${err?.message || err}`);
      return { ok: false, status, error: err };
    }
  }

  async function safePost(taskKey, path, body) {
    try {
      return { ok: true, data: await client.post(path, body) };
    } catch (err) {
      const status = getStatus(err);
      if (OPTIONAL_STATUSES.has(status)) {
        checkpoint?.markForbidden?.(taskKey, status);
        forbiddenEndpoints.push({ taskKey, status });
        logMsg(log, "warn", `${taskKey} -> HTTP ${status} (skipped)`);
        return { ok: false, status, forbidden: true };
      }
      errors.push({ taskKey, status, message: err?.message || String(err) });
      logMsg(log, "error", `${taskKey} failed: ${err?.message || err}`);
      return { ok: false, status, error: err };
    }
  }

  // 1. Location metadata
  {
    const res = await safeGet("crm:location_meta", `/locations/${encodeURIComponent(locationId)}`);
    if (res.ok && res.data) {
      const locDoc = res.data.location || res.data;
      const id = await emit("location_meta", { ...locDoc, id: locDoc.id || locationId });
      if (isHttpUrl(locDoc.logoUrl)) {
        await queueMedia({
          url: locDoc.logoUrl,
          kind: "image",
          collection: "location_meta",
          recordId: id,
          field: "logoUrl",
        });
      }
    }
  }

  // 2. Users
  {
    const res = await safeGet("crm:users", `/users/${qs({ locationId })}`);
    if (res.ok) {
      const users = extractArray(res.data, ["users", "items", "data"]);
      for (const u of users) {
        const id = await emit("users", u);
        if (isHttpUrl(u?.profilePhoto)) {
          await queueMedia({
            url: u.profilePhoto,
            kind: "image",
            collection: "users",
            recordId: id,
            field: "profilePhoto",
          });
        }
      }
    }
  }

  // 3. Tags, Custom Fields, Custom Values
  {
    const res = await safeGet("crm:tags", `/locations/${encodeURIComponent(locationId)}/tags`);
    if (res.ok) {
      for (const tag of extractArray(res.data, ["tags", "items"])) {
        await emit("tags", tag);
      }
    }
  }
  {
    const res = await safeGet("crm:custom_fields", `/locations/${encodeURIComponent(locationId)}/customFields`);
    if (res.ok) {
      for (const cf of extractArray(res.data, ["customFields", "fields", "items"])) {
        await emit("custom_fields", cf);
      }
    }
  }
  {
    const res = await safeGet("crm:custom_values", `/locations/${encodeURIComponent(locationId)}/customValues`);
    if (res.ok) {
      for (const cv of extractArray(res.data, ["customValues", "values", "items"])) {
        await emit("custom_values", cv);
      }
    }
  }

  // 4. Custom objects + records
  {
    const res = await safeGet("crm:custom_objects", `/objects/${qs({ locationId })}`);
    if (res.ok) {
      const objects = extractArray(res.data, ["objects", "schemas", "items"]);
      for (const obj of objects) {
        await emit("custom_objects", obj);
        const schemaKey = obj?.key || obj?.objectKey || obj?.schemaKey;
        if (!schemaKey || schemaKey === "contact" || schemaKey === "opportunity" || schemaKey === "business") {
          continue;
        }
        const seenRecIds = new Set();
        for (let page = 1; page <= MAX_PAGES; page++) {
          const rRes = await safePost(
            `crm:custom_object_records:${schemaKey}`,
            `/objects/${encodeURIComponent(schemaKey)}/records/search`,
            { locationId, page, pageLimit: 100 }
          );
          if (!rRes.ok) break;
          const recs = extractArray(rRes.data, ["records", "items", "data"]);
          let added = 0;
          for (const rec of recs) {
            const rid = normalizeExportedId(rec, "objrec");
            if (seenRecIds.has(rid)) continue;
            seenRecIds.add(rid);
            added++;
            await emit("custom_object_records", { ...rec, id: rid, objectKey: rec.objectKey || schemaKey });
          }
          if (added === 0 || recs.length < 100) break;
        }
      }
    }
  }

  // 5. Businesses
  {
    const res = await safeGet("crm:businesses", `/businesses/${qs({ locationId })}`);
    if (res.ok) {
      for (const biz of extractArray(res.data, ["businesses", "items"])) {
        await emit("businesses", biz);
      }
    }
  }

  // 6. Smart lists
  {
    const res = await safeGet("crm:smart_lists", `/contacts/smart-lists${qs({ locationId })}`);
    if (res.ok) {
      for (const sl of extractArray(res.data, ["smartLists", "lists", "items"])) {
        await emit("smart_lists", sl);
      }
    }
  }

  // 7. Contacts (POST /contacts/search/2 with fallback GET /contacts/?locationId=&limit=100)
  const contactSummaries = [];
  const seenContactListIds = new Set();
  let useGetFallback = false;

  for (let page = 1; page <= MAX_PAGES; page++) {
    let res;
    try {
      res = await client.post("/contacts/search/2", { locationId, page, pageLimit: 100 });
    } catch (err) {
      const status = getStatus(err);
      if (page === 1 && (status === 403 || status === 404 || status === 405 || status === 422 || status === 501)) {
        logMsg(log, "warn", `POST /contacts/search/2 returned HTTP ${status}; falling back to GET /contacts/`);
        useGetFallback = true;
        break;
      }
      if (OPTIONAL_STATUSES.has(status)) {
        checkpoint?.markForbidden?.("crm:contacts:search", status);
        forbiddenEndpoints.push({ taskKey: "crm:contacts:search", status });
        break;
      }
      errors.push({ taskKey: "crm:contacts:search", status, message: err?.message || String(err) });
      break;
    }

    const batch = extractArray(res, ["contacts", "items", "data"]);
    let newCount = 0;
    for (const c of batch) {
      const cid = c?.id || c?._id;
      if (!cid || seenContactListIds.has(String(cid))) continue;
      seenContactListIds.add(String(cid));
      contactSummaries.push(c);
      newCount++;
    }
    if (newCount === 0 || batch.length < 100) break;
  }

  if (useGetFallback) {
    let startAfterId = "";
    let startAfter = "";
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res = await safeGet(
        "crm:contacts:list",
        `/contacts/${qs({ locationId, limit: 100, startAfterId, startAfter })}`
      );
      if (!res.ok) break;
      const batch = extractArray(res.data, ["contacts", "items"]);
      let newCount = 0;
      for (const c of batch) {
        const cid = c?.id || c?._id;
        if (!cid || seenContactListIds.has(String(cid))) continue;
        seenContactListIds.add(String(cid));
        contactSummaries.push(c);
        newCount++;
      }
      const meta = extractMeta(res.data);
      const nextId = meta.startAfterId || "";
      const nextAfter = meta.startAfter ?? "";
      if (newCount === 0 || batch.length < 100 || (!nextId && nextAfter === "")) break;
      startAfterId = nextId;
      startAfter = nextAfter;
    }
  }

  // Per-contact parallel pool: detail + notes + tasks
  await runPool(contactSummaries, DETAIL_CONCURRENCY, async (summary) => {
    const cid = String(summary.id || summary._id);
    let contactDoc = summary;

    const detailRes = await safeGet(`crm:contact:${cid}`, `/contacts/${encodeURIComponent(cid)}`);
    if (detailRes.ok && detailRes.data) {
      const d = detailRes.data.contact || detailRes.data;
      if (d && typeof d === "object") contactDoc = { ...summary, ...d, id: d.id || cid };
    }

    const emittedId = await emit("contacts", contactDoc);
    if (isHttpUrl(contactDoc?.profilePhoto)) {
      await queueMedia({
        url: contactDoc.profilePhoto,
        kind: "image",
        collection: "contacts",
        recordId: emittedId,
        field: "profilePhoto",
      });
    }

    const notesRes = await safeGet(`crm:contact_notes:${cid}`, `/contacts/${encodeURIComponent(cid)}/notes`);
    if (notesRes.ok) {
      for (const note of extractArray(notesRes.data, ["notes", "items"])) {
        await emit("notes", { ...note, contactId: note?.contactId || cid });
      }
    }

    const tasksRes = await safeGet(`crm:contact_tasks:${cid}`, `/contacts/${encodeURIComponent(cid)}/tasks`);
    if (tasksRes.ok) {
      for (const task of extractArray(tasksRes.data, ["tasks", "items"])) {
        await emit("tasks", { ...task, contactId: task?.contactId || cid });
      }
    }
  });

  // 8. Pipelines
  {
    const res = await safeGet("crm:pipelines", `/opportunities/pipelines${qs({ locationId })}`);
    if (res.ok) {
      for (const p of extractArray(res.data, ["pipelines", "items"])) {
        await emit("pipelines", p);
      }
    }
  }

  // 9. Opportunities (POST /opportunities/search with fallback GET /opportunities/search?location_id=)
  {
    const seenOppIds = new Set();
    let oppFallback = false;

    for (let page = 1; page <= MAX_PAGES; page++) {
      let res;
      try {
        res = await client.post("/opportunities/search", { locationId, limit: 100, page });
      } catch (err) {
        const status = getStatus(err);
        if (page === 1 && (status === 403 || status === 404 || status === 405 || status === 422 || status === 501)) {
          logMsg(log, "warn", `POST /opportunities/search returned HTTP ${status}; falling back to GET`);
          oppFallback = true;
          break;
        }
        if (OPTIONAL_STATUSES.has(status)) {
          checkpoint?.markForbidden?.("crm:opportunities:search", status);
          forbiddenEndpoints.push({ taskKey: "crm:opportunities:search", status });
          break;
        }
        errors.push({ taskKey: "crm:opportunities:search", status, message: err?.message || String(err) });
        break;
      }

      const batch = extractArray(res, ["opportunities", "items", "data"]);
      let newCount = 0;
      for (const opp of batch) {
        const oid = normalizeExportedId(opp, "opp");
        if (seenOppIds.has(oid)) continue;
        seenOppIds.add(oid);
        newCount++;
        await emit("opportunities", { ...opp, id: oid });
      }
      if (newCount === 0 || batch.length < 100) break;
    }

    if (oppFallback) {
      let startAfterId = "";
      let startAfter = "";
      for (let page = 1; page <= MAX_PAGES; page++) {
        const res = await safeGet(
          "crm:opportunities:get",
          `/opportunities/search${qs({ location_id: locationId, limit: 100, page, startAfterId, startAfter })}`
        );
        if (!res.ok) break;
        const batch = extractArray(res.data, ["opportunities", "items"]);
        let newCount = 0;
        for (const opp of batch) {
          const oid = normalizeExportedId(opp, "opp");
          if (seenOppIds.has(oid)) continue;
          seenOppIds.add(oid);
          newCount++;
          await emit("opportunities", { ...opp, id: oid });
        }
        const meta = extractMeta(res.data);
        const nextId = meta.startAfterId || "";
        const nextAfter = meta.startAfter ?? "";
        if (newCount === 0 || batch.length < 100) break;
        if (nextId) startAfterId = nextId;
        if (nextAfter !== "") startAfter = nextAfter;
      }
    }
  }

  return { domain: "crm", counts, mediaQueued, forbiddenEndpoints, errors };
}
