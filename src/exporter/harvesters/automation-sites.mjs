import { normalizeExportedId } from "../contract.mjs";

const OPTIONAL_STATUSES = new Set([401, 403, 404, 422]);
const MAX_PAGES = 500;
const DETAIL_CONCURRENCY = 6;
const ASSET_URL_RE = /https?:\/\/[^\s"'<>)]+/gi;
const ASSET_EXT_OR_HOST_RE = /\.(png|jpe?g|gif|webp|svg|ico|mp4|webm|pdf|woff2?)(\?|$)|msgsndr|filesafe|leadconnectorhq|storage\.googleapis\.com/i;

function getStatus(err) {
  const s = err?.status ?? err?.statusCode ?? err?.response?.status ?? null;
  return typeof s === "number" ? s : null;
}

function logMsg(log, level, message) {
  if (!log) return;
  if (typeof log === "function") log(`[automation-sites:${level}] ${message}`);
  else if (typeof log[level] === "function") log[level](`[automation-sites] ${message}`);
  else if (typeof log.info === "function") log.info(`[automation-sites:${level}] ${message}`);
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

function collectAssetUrls(obj, out = new Set(), depth = 0) {
  if (depth > 8 || obj === null || obj === undefined) return out;
  if (typeof obj === "string") {
    const matches = obj.match(ASSET_URL_RE);
    if (matches) {
      for (const m of matches) {
        if (ASSET_EXT_OR_HOST_RE.test(m)) out.add(m);
      }
    }
    return out;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) collectAssetUrls(item, out, depth + 1);
    return out;
  }
  if (typeof obj === "object") {
    for (const v of Object.values(obj)) collectAssetUrls(v, out, depth + 1);
  }
  return out;
}

export async function harvestAutomationSites({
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
    if (!payload?.url || !/^https?:\/\//i.test(payload.url)) return;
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

  // 1. Workflows (list + per-workflow detail)
  {
    const res = await safeGet("auto:workflows", `/workflows/${qs({ locationId })}`);
    if (res.ok) {
      const workflows = extractArray(res.data, ["workflows", "items", "data"]);
      await runPool(workflows, DETAIL_CONCURRENCY, async (wf) => {
        const wid = wf?.id || wf?._id;
        let full = wf;
        if (wid) {
          // Fetch full internal GHL workflow definition via /workflow/:locationId/:wid (fallback /workflows/:wid)
          let detailRes = await safeGet(
            `auto:workflow_detail:${wid}`,
            `/workflow/${encodeURIComponent(locationId)}/${encodeURIComponent(wid)}`
          );
          if (!detailRes.ok) {
            detailRes = await safeGet(
              `auto:workflow_detail_alt:${wid}`,
              `/workflows/${encodeURIComponent(wid)}${qs({ locationId })}`
            );
          }
          if (detailRes.ok && detailRes.data && typeof detailRes.data === "object") {
            const d = detailRes.data.workflow || detailRes.data;
            if (d && typeof d === "object") full = { ...wf, ...d, id: wid };
          }
          if (typeof full?.fileUrl === "string" && /^https?:\/\//i.test(full.fileUrl)) {
            try {
              const binRes = await client.downloadBinary(full.fileUrl);
              if (binRes?.ok && binRes.buffer) {
                full.workflowFileJson = JSON.parse(binRes.buffer.toString("utf8"));
              }
            } catch {}
          }
          // Normalize internal GHL workflowData.templates into ReactFlow nodes/edges for offline visual rendering
          const wd = full.workflowData || full.workflowFileJson || {};
          if (!Array.isArray(full.nodes) || full.nodes.length === 0) {
            const templates = Array.isArray(wd.templates) ? [...wd.templates].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)) : [];
            if (templates.length > 0) {
              const nodes = [];
              const edges = [];
              const triggers = [];
              const actions = [];
              let y = 40;
              let prevId = null;
              templates.forEach((step, idx) => {
                const sid = step.id || `step_${idx}`;
                const stype = String(step.type || step.actionType || step.templateType || "action").toLowerCase();
                const isTrigger = idx === 0 && (stype.includes("trigger") || step.isTrigger);
                const ntype = isTrigger ? "trigger" : stype.includes("wait") || stype.includes("drip") ? "wait" : (stype.includes("if") || stype.includes("condition") || stype.includes("branch") || stype.includes("split")) ? "condition" : "action";
                const label = step.name || step.title || step.attributes?.name || step.type || `Step ${idx + 1}`;
                if (isTrigger) triggers.push(step);
                else actions.push(step);
                nodes.push({
                  id: sid,
                  type: ntype,
                  label,
                  actionType: stype,
                  config: step.attributes || step,
                  position: { x: 260, y },
                  data: { label, nodeType: ntype, actionType: stype, config: step.attributes || step },
                });
                if (prevId) edges.push({ id: `e_${prevId}_${sid}`, source: prevId, target: sid, type: "ghlPlus" });
                prevId = sid;
                y += 125;
              });
              full.triggers = triggers;
              full.actions = actions;
              full.nodes = nodes;
              full.edges = edges;
            }
          }
        }
        await emit("workflows", full);
      });
    }
  }

  // 2. Campaigns
  {
    const res = await safeGet("auto:campaigns", `/campaigns/${qs({ locationId })}`);
    if (res.ok) {
      for (const camp of extractArray(res.data, ["campaigns", "items"])) {
        await emit("automation_campaigns", camp);
      }
    }
  }

  // 3. Funnels + per-funnel detail + pages + asset URLs
  {
    const res = await safeGet("sites:funnels", `/funnels/funnel/list${qs({ locationId })}`);
    if (res.ok) {
      const funnels = extractArray(res.data, ["funnels", "items", "data"]);
      for (const fn of funnels) {
        const fnId = fn?.id || fn?._id;
        let full = fn;

        if (fnId) {
          const detailRes = await safeGet(
            `sites:funnel_detail:${fnId}`,
            `/funnels/funnel/${encodeURIComponent(fnId)}${qs({ locationId })}`
          );
          if (detailRes.ok && detailRes.data && typeof detailRes.data === "object") {
            const d = detailRes.data.funnel || detailRes.data;
            if (d && typeof d === "object") full = { ...fn, ...d, id: d.id || fnId };
          }

          const pages = [];
          const seenPageIds = new Set();
          for (let page = 0; page < MAX_PAGES; page++) {
            const offset = page * 100;
            const pRes = await safeGet(
              `sites:funnel_pages:${fnId}`,
              `/funnels/page${qs({ funnelId: fnId, locationId, limit: 100, offset })}`
            );
            if (!pRes.ok) break;
            const batch = extractArray(pRes.data, ["pages", "items", "data"]);
            let added = 0;
            for (const p of batch) {
              const pid = normalizeExportedId(p, "page");
              if (seenPageIds.has(pid)) continue;
              seenPageIds.add(pid);
              pages.push(p);
              added++;
            }
            if (added === 0 || batch.length < 100) break;
          }
          if (pages.length > 0) full = { ...full, pages };
        }

        const emittedId = await emit("funnels", full);
        const assetUrls = collectAssetUrls(full);
        for (const url of assetUrls) {
          await queueMedia({
            url,
            kind: "asset",
            collection: "funnels",
            recordId: emittedId,
            field: "assets",
          });
        }
      }
    }
  }

  // 4. Forms + Form Submissions
  {
    const res = await safeGet("sites:forms", `/forms/${qs({ locationId })}`);
    if (res.ok) {
      for (const form of extractArray(res.data, ["forms", "items"])) {
        await emit("forms", form);
      }
    }

    const seenSubIds = new Set();
    for (let page = 1; page <= MAX_PAGES; page++) {
      const sRes = await safeGet(
        "sites:form_submissions",
        `/forms/submissions${qs({ locationId, limit: 100, page })}`
      );
      if (!sRes.ok) break;
      const batch = extractArray(sRes.data, ["submissions", "items", "data"]);
      let added = 0;
      for (const sub of batch) {
        const sid = normalizeExportedId(sub, "fsub");
        if (seenSubIds.has(sid)) continue;
        seenSubIds.add(sid);
        added++;
        await emit("form_submissions", { ...sub, id: sid });
      }
      if (added === 0 || batch.length < 100) break;
    }
  }

  // 5. Surveys + Survey Submissions
  {
    const res = await safeGet("sites:surveys", `/surveys/${qs({ locationId })}`);
    if (res.ok) {
      for (const survey of extractArray(res.data, ["surveys", "items"])) {
        await emit("surveys", survey);
      }
    }

    const seenSubIds = new Set();
    for (let page = 1; page <= MAX_PAGES; page++) {
      const sRes = await safeGet(
        "sites:survey_submissions",
        `/surveys/submissions${qs({ locationId, limit: 100, page })}`
      );
      if (!sRes.ok) break;
      const batch = extractArray(sRes.data, ["submissions", "items", "data"]);
      let added = 0;
      for (const sub of batch) {
        const sid = normalizeExportedId(sub, "ssub");
        if (seenSubIds.has(sid)) continue;
        seenSubIds.add(sid);
        added++;
        await emit("survey_submissions", { ...sub, id: sid });
      }
      if (added === 0 || batch.length < 100) break;
    }
  }

  // 6. Blogs + Blog Posts
  {
    const blogs = [];
    const seenBlogIds = new Set();
    for (let page = 0; page < MAX_PAGES; page++) {
      const skip = page * 50;
      const res = await safeGet(
        "sites:blogs",
        `/blogs/site/all${qs({ locationId, skip, limit: 50 })}`
      );
      if (!res.ok) break;
      const batch = extractArray(res.data, ["blogs", "data", "items"]);
      let added = 0;
      for (const b of batch) {
        const bid = normalizeExportedId(b, "blog");
        if (seenBlogIds.has(bid)) continue;
        seenBlogIds.add(bid);
        blogs.push(b);
        await emit("blogs", { ...b, id: bid });
        added++;
      }
      if (added === 0 || batch.length < 50) break;
    }

    for (const blog of blogs) {
      const blogId = blog?.id || blog?._id;
      if (!blogId) continue;
      const seenPostIds = new Set();
      for (let page = 0; page < MAX_PAGES; page++) {
        const offset = page * 50;
        const pRes = await safeGet(
          `sites:blog_posts:${blogId}`,
          `/blogs/posts/all${qs({ locationId, blogId, limit: 50, offset })}`
        );
        if (!pRes.ok) break;
        const batch = extractArray(pRes.data, ["posts", "blogs", "data", "items"]);
        let added = 0;
        for (const post of batch) {
          const pid = normalizeExportedId(post, "bpost");
          if (seenPostIds.has(pid)) continue;
          seenPostIds.add(pid);
          added++;
          const emittedId = await emit("blog_posts", { ...post, id: pid, blogId: post?.blogId || blogId });
          if (post?.imageUrl && /^https?:\/\//i.test(post.imageUrl)) {
            await queueMedia({
              url: post.imageUrl,
              kind: "image",
              collection: "blog_posts",
              recordId: emittedId,
              field: "imageUrl",
            });
          }
        }
        if (added === 0 || batch.length < 50) break;
      }
    }
  }

  // 7. URL redirects
  {
    const seenRedirectIds = new Set();
    for (let page = 0; page < MAX_PAGES; page++) {
      const offset = page * 100;
      const res = await safeGet(
        "sites:url_redirects",
        `/funnels/lookup/redirect/list${qs({ locationId, limit: 100, offset })}`
      );
      if (!res.ok) break;
      const batch = extractArray(res.data, ["data", "redirects", "items"]);
      let added = 0;
      for (const r of batch) {
        const rid = normalizeExportedId(r, "redir");
        if (seenRedirectIds.has(rid)) continue;
        seenRedirectIds.add(rid);
        added++;
        await emit("url_redirects", { ...r, id: rid });
      }
      if (added === 0 || batch.length < 100) break;
    }
  }

  // 8. Domains
  {
    let res = await safeGet("sites:domains", `/domains${qs({ locationId })}`);
    if (!res.ok && res.status === 404) {
      res = await safeGet("sites:domains_hub", `/domains/hub${qs({ locationId })}`);
    }
    if (res.ok) {
      for (const d of extractArray(res.data, ["domains", "items", "data"])) {
        await emit("domains", d);
      }
    }
  }

  return { domain: "automation-sites", counts, mediaQueued, forbiddenEndpoints, errors };
}
