import { normalizeExportedId } from "../contract.mjs";

const OPTIONAL_STATUSES = new Set([401, 403, 404, 422]);
const MAX_PAGES = 500;
const DETAIL_CONCURRENCY = 6;

function getStatus(err) {
  const s = err?.status ?? err?.statusCode ?? err?.response?.status ?? null;
  return typeof s === "number" ? s : null;
}

function logMsg(log, level, message) {
  if (!log) return;
  if (typeof log === "function") log(`[commerce-agency:${level}] ${message}`);
  else if (typeof log[level] === "function") log[level](`[commerce-agency] ${message}`);
  else if (typeof log.info === "function") log.info(`[commerce-agency:${level}] ${message}`);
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

export async function harvestCommerceAgency({
  client,
  locationId,
  companyId,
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

  async function paginateOffset(taskKey, collection, buildPath, keys, limit = 100, onItem = null) {
    const collected = [];
    const seenIds = new Set();
    for (let page = 0; page < MAX_PAGES; page++) {
      const offset = page * limit;
      const res = await safeGet(taskKey, buildPath(offset, limit));
      if (!res.ok) return { ok: false, status: res.status, items: collected };
      const batch = extractArray(res.data, keys);
      let added = 0;
      for (const item of batch) {
        const id = normalizeExportedId(item, collection);
        if (seenIds.has(id)) continue;
        seenIds.add(id);
        collected.push({ ...item, id });
        const emittedId = await emit(collection, { ...item, id });
        if (onItem) await onItem(item, emittedId);
        added++;
      }
      if (added === 0 || batch.length < limit) break;
    }
    return { ok: true, items: collected };
  }

  // 1. Products + per-product prices
  const productsRes = await paginateOffset(
    "commerce:products",
    "products",
    (offset, limit) => `/products/${qs({ locationId, limit, offset })}`,
    ["products", "items", "data"],
    100,
    async (prod, emittedId) => {
      if (isHttpUrl(prod?.image)) {
        await queueMedia({ url: prod.image, kind: "image", collection: "products", recordId: emittedId, field: "image" });
      }
      if (Array.isArray(prod?.medias)) {
        for (let i = 0; i < prod.medias.length; i++) {
          const m = prod.medias[i];
          if (isHttpUrl(m?.url)) {
            await queueMedia({
              url: m.url,
              kind: "media",
              collection: "products",
              recordId: emittedId,
              field: `medias[${i}].url`,
              filename: m?.name,
            });
          }
        }
      }
    }
  );

  await runPool(productsRes.items, DETAIL_CONCURRENCY, async (prod) => {
    const pid = prod?.id || prod?._id;
    if (!pid) return;
    const pRes = await safeGet(
      `commerce:product_prices:${pid}`,
      `/products/${encodeURIComponent(pid)}/price${qs({ locationId })}`
    );
    if (pRes.ok) {
      for (const price of extractArray(pRes.data, ["prices", "items", "data"])) {
        await emit("product_prices", { ...price, productId: price?.productId || pid });
      }
    }
  });

  // 2. Invoices (+ estimates, schedules, templates)
  await paginateOffset(
    "commerce:invoices",
    "invoices",
    (offset, limit) => `/invoices/${qs({ altId: locationId, altType: "location", limit, offset })}`,
    ["invoices", "data", "items"]
  );
  await paginateOffset(
    "commerce:invoice_estimates",
    "invoice_estimates",
    (offset, limit) => `/invoices/estimate/list${qs({ altId: locationId, altType: "location", limit, offset })}`,
    ["estimates", "data", "items"]
  );
  await paginateOffset(
    "commerce:invoice_schedules",
    "invoice_schedules",
    (offset, limit) => `/invoices/schedule${qs({ altId: locationId, altType: "location", limit, offset })}`,
    ["schedules", "data", "items"]
  );
  await paginateOffset(
    "commerce:invoice_templates",
    "invoice_templates",
    (offset, limit) => `/invoices/template${qs({ altId: locationId, altType: "location", limit, offset })}`,
    ["templates", "data", "items"]
  );

  // 3. Payments (orders, transactions, subscriptions, coupons)
  await paginateOffset(
    "commerce:payment_orders",
    "payment_orders",
    (offset, limit) => `/payments/orders${qs({ altId: locationId, altType: "location", limit, offset })}`,
    ["data", "orders", "items"]
  );
  await paginateOffset(
    "commerce:payment_transactions",
    "payment_transactions",
    (offset, limit) => `/payments/transactions${qs({ altId: locationId, altType: "location", limit, offset })}`,
    ["data", "transactions", "items"]
  );
  await paginateOffset(
    "commerce:payment_subscriptions",
    "payment_subscriptions",
    (offset, limit) => `/payments/subscriptions${qs({ altId: locationId, altType: "location", limit, offset })}`,
    ["data", "subscriptions", "items"]
  );
  {
    const coupons = await paginateOffset(
      "commerce:payment_coupons",
      "payment_coupons",
      (offset, limit) => `/payments/coupon/list${qs({ altId: locationId, altType: "location", limit, offset })}`,
      ["data", "coupons", "items"]
    );
    if (!coupons.ok && coupons.status === 404) {
      await paginateOffset(
        "commerce:payment_coupons_alt",
        "payment_coupons",
        (offset, limit) => `/payments/coupon${qs({ altId: locationId, altType: "location", limit, offset })}`,
        ["data", "coupons", "items"]
      );
    }
  }

  // 4. Email templates & campaigns
  await paginateOffset(
    "marketing:email_templates",
    "email_templates",
    (offset, limit) => `/emails/builder${qs({ locationId, limit, offset })}`,
    ["builders", "templates", "data", "items"]
  );
  await paginateOffset(
    "marketing:email_campaigns",
    "email_campaigns",
    (offset, limit) => `/emails/schedule${qs({ locationId, limit, offset })}`,
    ["schedules", "campaigns", "data", "items"]
  );

  // 5. Social media posting accounts + posts (allowlisted POST)
  {
    const accRes = await safeGet(
      "social:accounts",
      `/social-media-posting/${encodeURIComponent(locationId)}/accounts`
    );
    if (accRes.ok) {
      const accounts = extractArray(accRes.data, ["accounts", "results", "data", "items"]);
      for (const acc of accounts) {
        await emit("social_posts", { ...acc, _recordType: "account" });
      }
    }

    const seenPostIds = new Set();
    for (let page = 0; page < MAX_PAGES; page++) {
      const skip = page * 100;
      const postRes = await safePost(
        "social:posts",
        `/social-media-posting/${encodeURIComponent(locationId)}/posts/list`,
        { limit: 100, skip }
      );
      if (!postRes.ok) break;
      const posts = extractArray(postRes.data, ["posts", "results", "data", "items"]);
      let added = 0;
      for (const p of posts) {
        const pid = normalizeExportedId(p, "spost");
        if (seenPostIds.has(pid)) continue;
        seenPostIds.add(pid);
        added++;
        await emit("social_posts", { ...p, id: pid });
      }
      if (added === 0 || posts.length < 100) break;
    }
  }

  // 6. AI agents, knowledge bases, conversation AI agents
  {
    const res = await safeGet("ai:voice_agents", `/voice-ai/agents${qs({ locationId })}`);
    if (res.ok) {
      for (const a of extractArray(res.data, ["agents", "items", "data"])) {
        await emit("ai_agents", a);
      }
    }
  }
  {
    const res = await safeGet("ai:knowledge_bases", `/knowledge-bases/${qs({ locationId })}`);
    if (res.ok) {
      for (const kb of extractArray(res.data, ["knowledgeBases", "items", "data"])) {
        await emit("knowledge_bases", kb);
      }
    }
  }
  {
    const res = await safeGet("ai:conv_ai_agents", `/conversation-ai/agents${qs({ locationId })}`);
    if (res.ok) {
      for (const a of extractArray(res.data, ["agents", "items", "data"])) {
        await emit("conv_ai_agents", a);
      }
    }
  }

  // 7. Media files AND folders (queue EVERY file URL!)
  await paginateOffset(
    "media:files",
    "media_files",
    (offset, limit) =>
      `/medias/files${qs({
        altId: locationId,
        altType: "location",
        type: "file",
        sortBy: "createdAt",
        sortOrder: "desc",
        limit,
        offset,
      })}`,
    ["files", "items", "data"],
    100,
    async (file, emittedId) => {
      const url = file?.url || file?.fileUrl || file?.downloadUrl;
      if (isHttpUrl(url)) {
        await queueMedia({
          url,
          kind: "media",
          collection: "media_files",
          recordId: emittedId,
          field: "url",
          filename: file?.name || file?.fileName,
        });
      }
    }
  );
  await paginateOffset(
    "media:folders",
    "media_files",
    (offset, limit) =>
      `/medias/files${qs({
        altId: locationId,
        altType: "location",
        type: "folder",
        sortBy: "createdAt",
        sortOrder: "desc",
        limit,
        offset,
      })}`,
    ["files", "folders", "items", "data"],
    100
  );

  // 8. Reporting dashboards
  {
    const res = await safeGet("reporting:dashboards", `/reporting/dashboards${qs({ locationId })}`);
    if (res.ok) {
      for (const d of extractArray(res.data, ["dashboards", "items", "data"])) {
        await emit("reporting_dashboards", d);
      }
    }
  }

  // 9. Reviews (fallback /locations/:loc/reviews)
  {
    let res = await safeGet("reputation:reviews", `/reputation/reviews${qs({ locationId, limit: 50 })}`);
    if (!res.ok && res.status === 404) {
      res = await safeGet(
        "reputation:reviews_alt",
        `/locations/${encodeURIComponent(locationId)}/reviews`
      );
    }
    if (res.ok) {
      for (const r of extractArray(res.data, ["reviews", "items", "data"])) {
        await emit("reviews", r);
      }
    }
  }

  // 10. Courses / Memberships
  {
    let res = await safeGet("courses:list", `/courses/${qs({ locationId })}`);
    if (!res.ok && res.status === 404) {
      res = await safeGet("courses:memberships", `/memberships/products${qs({ locationId })}`);
    }
    if (!res.ok && res.status === 404) {
      res = await safeGet("courses:products", `/courses/products${qs({ locationId })}`);
    }
    if (res.ok) {
      for (const c of extractArray(res.data, ["courses", "products", "items", "data"])) {
        await emit("courses", c);
      }
    }
  }

  // 11. Agency Snapshots & SaaS Plans (requires companyId)
  if (companyId) {
    {
      const res = await safeGet("agency:snapshots", `/snapshots/${qs({ companyId })}`);
      if (res.ok) {
        for (const s of extractArray(res.data, ["snapshots", "items", "data"])) {
          await emit("snapshots", s);
        }
      }
    }
    {
      const res = await safeGet("agency:saas_plans", `/saas/plans${qs({ companyId })}`);
      if (res.ok) {
        for (const p of extractArray(res.data, ["plans", "items", "data"])) {
          await emit("saas_plans", p);
        }
      }
    }
  } else {
    logMsg(log, "warn", "companyId not provided; skipping snapshots and saas_plans");
  }

  // 12. Audit logs
  {
    const seenLogIds = new Set();
    for (let page = 1; page <= MAX_PAGES; page++) {
      const res = await safeGet(
        "reporting:audit_logs",
        `/audit/logs${qs({ locationId, limit: 100, page })}`
      );
      if (!res.ok) break;
      const batch = extractArray(res.data, ["logs", "auditLogs", "items", "data"]);
      let added = 0;
      for (const entry of batch) {
        const lid = normalizeExportedId(entry, "audit");
        if (seenLogIds.has(lid)) continue;
        seenLogIds.add(lid);
        added++;
        await emit("reporting_audit_logs", { ...entry, id: lid });
      }
      if (added === 0 || batch.length < 100) break;
    }
  }

  return { domain: "commerce-agency", counts, mediaQueued, forbiddenEndpoints, errors };
}
