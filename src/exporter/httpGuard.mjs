import fs from "node:fs";
import path from "node:path";
import {
  DEFAULT_BASE_URL,
  ReadOnlyViolationError,
  isAllowlistedReadOnlyRequest,
} from "./contract.mjs";

const SENSITIVE_HEADERS = new Set(["token-id", "authorization", "cookie", "set-cookie"]);
const RETRYABLE_STATUSES = new Set([429, 502, 503, 504]);
const MAX_BACKOFF_MS = 10_000;
const BASE_BACKOFF_MS = 500;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseRetryAfterMs(headerVal) {
  if (!headerVal) return null;
  const trimmed = String(headerVal).trim();
  if (!trimmed) return null;
  const secs = Number(trimmed);
  if (Number.isFinite(secs) && secs >= 0) {
    return Math.round(secs * 1000);
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, dateMs - Date.now());
  }
  return null;
}

function headersToPlainObject(headers) {
  const out = {};
  if (!headers) return out;
  if (typeof headers.forEach === "function") {
    headers.forEach((value, key) => {
      out[String(key).toLowerCase()] = value;
    });
    return out;
  }
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined && v !== null) {
      out[String(k).toLowerCase()] = String(v);
    }
  }
  return out;
}

function mergeHeaders(...sources) {
  const merged = {};
  for (const src of sources) {
    if (!src) continue;
    for (const [k, v] of Object.entries(src)) {
      if (v === undefined || v === null) continue;
      merged[String(k).toLowerCase()] = String(v);
    }
  }
  return merged;
}

function redactErrorText(text) {
  let out = String(text || "");
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, "$1[REDACTED]");
  out = out.replace(/((?:token-id|authorization|cookie)\s*[:=]\s*)[^\s,;]+/gi, "$1[REDACTED]");
  return out;
}

function buildUrl(baseUrl, pathOrUrl, query) {
  let url;
  if (/^https?:\/\//i.test(String(pathOrUrl || ""))) {
    url = new URL(String(pathOrUrl));
  } else {
    const base = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, "");
    const rel = String(pathOrUrl || "").startsWith("/")
      ? String(pathOrUrl || "")
      : `/${String(pathOrUrl || "")}`;
    url = new URL(`${base}${rel}`);
  }
  if (query && typeof query === "object") {
    for (const [key, val] of Object.entries(query)) {
      if (val === undefined || val === null) continue;
      if (Array.isArray(val)) {
        for (const item of val) {
          if (item !== undefined && item !== null) {
            url.searchParams.append(key, String(item));
          }
        }
      } else {
        url.searchParams.set(key, String(val));
      }
    }
  }
  return url.toString();
}

function shouldAttachAuthForUrl(targetUrl, baseUrl) {
  try {
    const targetHost = new URL(targetUrl).hostname.toLowerCase();
    const baseHost = new URL(baseUrl).hostname.toLowerCase();
    if (targetHost === baseHost) return true;
    if (targetHost === "leadconnectorhq.com" || targetHost.endsWith(".leadconnectorhq.com")) {
      return true;
    }
    if (targetHost === "gohighlevel.com" || targetHost.endsWith(".gohighlevel.com")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function createReadOnlyClient({
  baseUrl = DEFAULT_BASE_URL,
  authKeeper = null,
  concurrency = 12,
  auditLogPath = null,
  maxRetries = 4,
  timeoutMs = 20_000,
  fetchImpl = globalThis.fetch,
} = {}) {
  if (typeof fetchImpl !== "function") {
    throw new TypeError("fetchImpl must be a function");
  }
  const effectiveConcurrency = Math.max(1, Number(concurrency) || 12);

  const stats = {
    totalRequests: 0,
    okRequests: 0,
    forbiddenCount: 0,
    notFoundCount: 0,
    errorCount: 0,
    blockedCount: 0,
    mutatingRequests: 0,
    retries: 0,
    bytesReceived: 0,
  };

  let auditDirEnsured = false;
  function writeAudit(entry) {
    if (!auditLogPath) return;
    try {
      if (!auditDirEnsured) {
        fs.mkdirSync(path.dirname(auditLogPath), { recursive: true });
        auditDirEnsured = true;
      }
      const safe = { ...entry };
      if (safe.headers && typeof safe.headers === "object") {
        const cleaned = {};
        for (const [k, v] of Object.entries(safe.headers)) {
          if (!SENSITIVE_HEADERS.has(String(k).toLowerCase())) {
            cleaned[k] = v;
          }
        }
        safe.headers = cleaned;
      }
      fs.appendFileSync(auditLogPath, `${JSON.stringify(safe)}\n`, "utf8");
    } catch {
      // Never break export flow on audit log write failure
    }
  }

  let active = 0;
  const waiters = [];
  function acquire() {
    if (active < effectiveConcurrency) {
      active++;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      waiters.push(() => {
        active++;
        resolve();
      });
    });
  }
  function release() {
    active = Math.max(0, active - 1);
    const next = waiters.shift();
    if (next) next();
  }

  let throttleUntil = 0;
  let refreshInFlight = null;
  function runRefreshOnce() {
    if (!authKeeper || typeof authKeeper.refresh !== "function") {
      return Promise.resolve(false);
    }
    if (!refreshInFlight) {
      refreshInFlight = Promise.resolve()
        .then(() => authKeeper.refresh())
        .catch(() => false)
        .finally(() => {
          refreshInFlight = null;
        });
    }
    return refreshInFlight;
  }

  async function executeRequest(method, pathOrUrl, opts = {}, { skipAuth = false } = {}) {
    const upperMethod = String(method || "").toUpperCase();
    const fullUrl = buildUrl(baseUrl, pathOrUrl, opts.query);

    const check = isAllowlistedReadOnlyRequest(upperMethod, fullUrl);
    if (!check.allowed) {
      stats.blockedCount++;
      writeAudit({
        ts: new Date().toISOString(),
        method: upperMethod,
        url: fullUrl,
        status: 0,
        blocked: true,
        reason: check.reason,
      });
      throw new ReadOnlyViolationError(upperMethod, fullUrl, check.reason);
    }

    const binary = Boolean(opts.binary);
    const allowStatus = Array.isArray(opts.allowStatus) ? opts.allowStatus : [];
    const hasBody = opts.body !== undefined && upperMethod !== "GET" && upperMethod !== "HEAD";
    let serializedBody;
    if (hasBody) {
      if (
        typeof opts.body === "string" ||
        opts.body instanceof Buffer ||
        opts.body instanceof Uint8Array
      ) {
        serializedBody = opts.body;
      } else {
        serializedBody = JSON.stringify(opts.body);
      }
    }

    await acquire();
    try {
      let attempt = 0;
      let didRefresh = false;

      while (true) {
        const waitThrottle = throttleUntil - Date.now();
        if (waitThrottle > 0) {
          await sleep(waitThrottle);
        }

        const authHeaders =
          !skipAuth && authKeeper && typeof authKeeper.getHeaders === "function"
            ? authKeeper.getHeaders()
            : null;
        const reqHeaders = mergeHeaders(
          authHeaders,
          hasBody && typeof opts.body === "object" && !(opts.body instanceof Uint8Array)
            ? { "content-type": "application/json" }
            : null,
          opts.headers
        );

        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        const startMs = Date.now();

        let res;
        try {
          stats.totalRequests++;
          res = await fetchImpl(fullUrl, {
            method: upperMethod,
            headers: reqHeaders,
            body: hasBody ? serializedBody : undefined,
            signal: controller.signal,
          });
        } catch (err) {
          clearTimeout(timer);
          const safeMsg = redactErrorText(err?.message || err);
          const durationMs = Date.now() - startMs;
          if (attempt < maxRetries) {
            const backoffMs = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, attempt));
            attempt++;
            stats.retries++;
            writeAudit({
              ts: new Date().toISOString(),
              method: upperMethod,
              url: fullUrl,
              status: 0,
              blocked: false,
              reason: `retry_network_error:${safeMsg}`,
              attempt,
              durationMs,
            });
            await sleep(backoffMs);
            continue;
          }
          stats.errorCount++;
          writeAudit({
            ts: new Date().toISOString(),
            method: upperMethod,
            url: fullUrl,
            status: 0,
            blocked: false,
            reason: `network_error:${safeMsg}`,
            attempt,
            durationMs,
          });
          const sanitizedErr = new Error(`Request failed for ${upperMethod} ${fullUrl}: ${safeMsg}`);
          sanitizedErr.name = err?.name || "Error";
          throw sanitizedErr;
        } finally {
          clearTimeout(timer);
        }

        const durationMs = Date.now() - startMs;
        const resHeaders = headersToPlainObject(res.headers);
        const contentType = resHeaders["content-type"] || "";

        if (res.status === 401 && !skipAuth && !didRefresh && authKeeper?.refresh) {
          const refreshed = await runRefreshOnce();
          if (refreshed) {
            didRefresh = true;
            stats.retries++;
            writeAudit({
              ts: new Date().toISOString(),
              method: upperMethod,
              url: fullUrl,
              status: 401,
              blocked: false,
              reason: "auth_refreshed_retry",
              durationMs,
            });
            continue;
          }
        }

        if (RETRYABLE_STATUSES.has(res.status) && attempt < maxRetries) {
          const retryAfterMs = parseRetryAfterMs(resHeaders["retry-after"]);
          const backoffMs =
            retryAfterMs !== null
              ? retryAfterMs
              : Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, attempt));
          if (res.status === 429) {
            throttleUntil = Math.max(throttleUntil, Date.now() + backoffMs);
          }
          attempt++;
          stats.retries++;
          writeAudit({
            ts: new Date().toISOString(),
            method: upperMethod,
            url: fullUrl,
            status: res.status,
            blocked: false,
            reason: `retry_status_${res.status}`,
            attempt,
            retryDelayMs: backoffMs,
            durationMs,
          });
          await sleep(backoffMs);
          continue;
        }

        let data = null;
        let buffer = null;
        let bytes = 0;

        if (binary) {
          const ab = await res.arrayBuffer();
          buffer = Buffer.from(ab);
          bytes = buffer.length;
        } else {
          const text = await res.text();
          bytes = Buffer.byteLength(text, "utf8");
          if (text.length > 0) {
            const trimmed = text.trim();
            const looksJson =
              contentType.toLowerCase().includes("json") ||
              trimmed.startsWith("{") ||
              trimmed.startsWith("[");
            if (looksJson) {
              try {
                data = JSON.parse(text);
              } catch {
                data = text;
              }
            } else {
              data = text;
            }
          }
        }

        stats.bytesReceived += bytes;

        if (res.status === 403) {
          stats.forbiddenCount++;
        } else if (res.status === 404) {
          stats.notFoundCount++;
        } else if (res.ok || allowStatus.includes(res.status)) {
          stats.okRequests++;
        } else {
          stats.errorCount++;
        }

        writeAudit({
          ts: new Date().toISOString(),
          method: upperMethod,
          url: fullUrl,
          status: res.status,
          blocked: false,
          bytes,
          durationMs,
          attempt,
        });

        return {
          ok: Boolean(res.ok),
          status: res.status,
          data,
          buffer,
          contentType,
          headers: resHeaders,
          url: fullUrl,
        };
      }
    } finally {
      release();
    }
  }

  return {
    request(method, pathOrUrl, opts = {}) {
      return executeRequest(method, pathOrUrl, opts, { skipAuth: false });
    },
    get(pathOrUrl, opts = {}) {
      return executeRequest("GET", pathOrUrl, opts, { skipAuth: false });
    },
    postSearch(pathOrUrl, body, opts = {}) {
      return executeRequest("POST", pathOrUrl, { ...opts, body }, { skipAuth: false });
    },
    post(pathOrUrl, body, opts = {}) {
      return executeRequest("POST", pathOrUrl, { ...opts, body }, { skipAuth: false });
    },
    downloadBinary(url, opts = {}) {
      const targetUrl = buildUrl(baseUrl, url, opts.query);
      const attachAuth = shouldAttachAuthForUrl(targetUrl, baseUrl);
      return executeRequest(
        "GET",
        url,
        { ...opts, binary: true },
        { skipAuth: !attachAuth }
      );
    },
    getStats() {
      return { ...stats };
    },
  };
}
