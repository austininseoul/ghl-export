import { normalizeExportedId } from "../contract.mjs";

const OPTIONAL_STATUSES = new Set([401, 403, 404, 422]);
const MAX_PAGES = 500;
const DETAIL_CONCURRENCY = 8;
const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_MS = 180 * DAY_MS;

function getStatus(err) {
  const s = err?.status ?? err?.statusCode ?? err?.response?.status ?? null;
  return typeof s === "number" ? s : null;
}

function logMsg(log, level, message) {
  if (!log) return;
  if (typeof log === "function") log(`[comms:${level}] ${message}`);
  else if (typeof log[level] === "function") log[level](`[comms] ${message}`);
  else if (typeof log.info === "function") log.info(`[comms:${level}] ${message}`);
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
  if (res.messages && typeof res.messages === "object" && Array.isArray(res.messages.messages)) {
    return res.messages.messages;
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

function isCallMessage(msg) {
  const t = String(msg?.type || msg?.messageType || "").toUpperCase();
  const ct = String(msg?.contentType || "").toLowerCase();
  return t === "TYPE_CALL" || t.includes("CALL") || ct.includes("call") || Boolean(msg?.call);
}

export async function harvestComms({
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
    if (!payload?.url) return;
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

  // 1. Conversations (cursor paginate via startAfterDate / lastMessageId / page)
  const conversations = [];
  {
    const seenConvIds = new Set();
    let startAfterDate = "";
    let lastMessageId = "";

    for (let page = 1; page <= MAX_PAGES; page++) {
      const query = { locationId, limit: 50 };
      if (startAfterDate) query.startAfterDate = startAfterDate;
      if (lastMessageId) query.lastMessageId = lastMessageId;

      const res = await safeGet("comms:conversations:search", `/conversations/search${qs(query)}`);
      if (!res.ok) break;

      const batch = extractArray(res.data, ["conversations", "items", "data"]);
      let newCount = 0;
      for (const conv of batch) {
        const cid = conv?.id || conv?._id;
        if (!cid || seenConvIds.has(String(cid))) continue;
        seenConvIds.add(String(cid));
        conversations.push(conv);
        await emit("conversations", conv);
        newCount++;
      }

      if (newCount === 0 || batch.length < 50) break;

      const last = batch[batch.length - 1];
      const nextDate =
        res.data?.startAfterDate ??
        last?.sort?.[0] ??
        last?.lastMessageDate ??
        last?.dateUpdated ??
        "";
      const nextMsgId = res.data?.lastMessageId || last?.lastMessageId || last?.id || "";

      if (nextDate && String(nextDate) !== String(startAfterDate)) {
        startAfterDate = String(nextDate);
      }
      if (nextMsgId && String(nextMsgId) !== String(lastMessageId)) {
        lastMessageId = String(nextMsgId);
      }
      if (!startAfterDate && !lastMessageId) break;
    }
  }

  // 2. Per-conversation messages (parallel pool, concurrency 8)
  await runPool(conversations, DETAIL_CONCURRENCY, async (conv) => {
    const convId = String(conv.id || conv._id);
    const seenMsgIds = new Set();
    let lastMessageId = "";

    for (let page = 1; page <= MAX_PAGES; page++) {
      const query = { limit: 50 };
      if (lastMessageId) query.lastMessageId = lastMessageId;

      const res = await safeGet(
        `comms:messages:${convId}`,
        `/conversations/${encodeURIComponent(convId)}/messages${qs(query)}`
      );
      if (!res.ok) break;

      const batch = extractArray(res.data, ["messages", "items", "data"]);
      let newCount = 0;

      for (const msg of batch) {
        const mid = msg?.id || msg?._id;
        if (!mid || seenMsgIds.has(String(mid))) continue;
        seenMsgIds.add(String(mid));
        newCount++;

        let enriched = { ...msg, id: String(mid), conversationId: msg?.conversationId || convId };

        // Queue attachments
        if (Array.isArray(msg?.attachments)) {
          for (let i = 0; i < msg.attachments.length; i++) {
            const att = msg.attachments[i];
            const url = typeof att === "string" ? att : att?.url || att?.downloadUrl;
            if (isHttpUrl(url)) {
              await queueMedia({
                url,
                kind: "attachment",
                collection: "messages",
                recordId: String(mid),
                field: `attachments[${i}]`,
                filename: typeof att === "object" ? att?.name || att?.fileName : undefined,
              });
            }
          }
        }

        // Call recording + transcription
        if (isCallMessage(msg)) {
          const recordingPath = `/conversations/messages/${encodeURIComponent(mid)}/locations/${encodeURIComponent(locationId)}/recording`;
          await queueMedia({
            url: recordingPath,
            kind: "recording",
            collection: "messages",
            recordId: String(mid),
            field: "recording",
            filename: `call-${mid}.mp3`,
          });

          const transRes = await safeGet(
            `comms:transcription:${mid}`,
            `/conversations/messages/${encodeURIComponent(mid)}/locations/${encodeURIComponent(locationId)}/transcription`
          );
          if (transRes.ok && transRes.data) {
            enriched = { ...enriched, transcription: transRes.data };
          }
        }

        await emit("messages", enriched);
      }

      const nextPage = res.data?.messages?.nextPage ?? res.data?.nextPage;
      const nextCursor =
        res.data?.messages?.lastMessageId ||
        res.data?.lastMessageId ||
        batch[batch.length - 1]?.id ||
        "";

      if (newCount === 0 || nextPage === false || !nextCursor || String(nextCursor) === String(lastMessageId)) {
        break;
      }
      lastMessageId = String(nextCursor);
    }
  });

  // 3. Trigger links
  {
    const res = await safeGet("comms:trigger_links", `/links/${qs({ locationId })}`);
    if (res.ok) {
      for (const link of extractArray(res.data, ["links", "items"])) {
        await emit("conv_trigger_links", link);
      }
    }
  }

  // 4. Snippets / templates
  {
    const res = await safeGet(
      "comms:snippets",
      `/locations/${encodeURIComponent(locationId)}/templates${qs({ limit: 100 })}`
    );
    if (res.ok) {
      for (const tpl of extractArray(res.data, ["templates", "snippets", "items"])) {
        await emit("conv_snippets", tpl);
      }
    }
  }

  // 5. Phone numbers & pools
  {
    const res = await safeGet(
      "comms:phone_numbers",
      `/phone-system/numbers/location/${encodeURIComponent(locationId)}`
    );
    if (res.ok) {
      for (const num of extractArray(res.data, ["numbers", "phoneNumbers", "items"])) {
        await emit("phone_numbers", num);
      }
    }
  }
  {
    const res = await safeGet("comms:phone_number_pools", `/phone-system/number-pools${qs({ locationId })}`);
    if (res.ok) {
      for (const pool of extractArray(res.data, ["pools", "numberPools", "items"])) {
        await emit("phone_number_pools", pool);
      }
    }
  }

  // 6. Calendar groups
  {
    const res = await safeGet("comms:calendar_groups", `/calendars/groups${qs({ locationId })}`);
    if (res.ok) {
      for (const g of extractArray(res.data, ["groups", "items"])) {
        await emit("calendar_groups", g);
      }
    }
  }

  // 7. Calendars + 180-day windowed appointment sweep (-3y to +1y)
  const calendars = [];
  {
    const res = await safeGet("comms:calendars", `/calendars/${qs({ locationId })}`);
    if (res.ok) {
      for (const cal of extractArray(res.data, ["calendars", "items"])) {
        calendars.push(cal);
        await emit("calendars", cal);
      }
    }
  }

  const now = Date.now();
  const rangeStart = now - 3 * 365 * DAY_MS;
  const rangeEnd = now + 365 * DAY_MS;

  for (const cal of calendars) {
    const calId = cal?.id || cal?._id;
    if (!calId) continue;
    for (let start = rangeStart; start < rangeEnd; start += WINDOW_MS) {
      const end = Math.min(start + WINDOW_MS, rangeEnd);
      const res = await safeGet(
        `comms:appointments:${calId}`,
        `/calendars/events${qs({
          locationId,
          calendarId: calId,
          startTime: start,
          endTime: end,
        })}`
      );
      if (!res.ok) {
        if (res.forbidden) break;
        continue;
      }
      for (const ev of extractArray(res.data, ["events", "appointments", "items"])) {
        await emit("appointments", { ...ev, calendarId: ev?.calendarId || calId });
      }
    }
  }

  return { domain: "comms", counts, mediaQueued, forbiddenEndpoints, errors };
}
