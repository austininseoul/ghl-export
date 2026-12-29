// Shared contracts, constants, and read-only HTTP allowlist for `ghl-export`.

export const EXPORTER_VERSION = "1.0.0";
export const DEFAULT_BASE_URL = "https://backend.leadconnectorhq.com";
export const DEFAULT_API_VERSION = "2021-07-28";

// STRICT READ-ONLY POST ALLOWLIST:
// ONLY verified read-only search/list/reporting endpoints are permitted as POST.
// Every other POST, and ALL PUT/PATCH/DELETE requests, are physically blocked before fetch().
export const READ_ONLY_POST_PATTERNS = [
  /^\/contacts\/search(\/2)?\/?$/i,
  /^\/opportunities\/search\/?$/i,
  /^\/conversations\/search\/?$/i,
  /^\/objects\/[^/]+\/records\/search\/?$/i,
  /^\/reporting\/dashboards\/custom\/lead-source\/?$/i,
  /^\/reporting\/opportunities\/sales-velocity\/?$/i,
  /^\/reporting\/[^/]+\/(search|list|query|report|analytics|metrics|stats)\/?$/i,
  /^\/opportunities\/(forecast|sales-velocity)\/?$/i,
  /^\/social-media-posting\/[^/]+\/posts\/list\/?$/i,
  /^\/emails\/[^/]+\/list\/?$/i,
  /^\/audit\/logs\/search\/?$/i,
  /^\/workflows\/[^/]+\/logs\/search\/?$/i,
  /^\/reputation\/reviews\/search\/?$/i,
];

// Hard denylist checked BEFORE allowlist (defense in depth — can NEVER be allowed even if a pattern overlaps).
export const MUTATING_PATH_DENY_PATTERNS = [
  /\/messages(\/|$)/i,
  /\/sms(\/|$)/i,
  /\/send(\/|$)/i,
  /\/calls?(\/|$)/i,
  /\/dial(\/|$)/i,
  /\/enroll(\/|$)/i,
  /\/trigger(\/|$)/i,
  /\/upsert(\/|$)/i,
  /\/create(\/|$)/i,
  /\/update(\/|$)/i,
  /\/delete(\/|$)/i,
  /\/remove(\/|$)/i,
  /\/publish(\/|$)/i,
  /\/deploy(\/|$)/i,
  /\/invite(\/|$)/i,
  /\/bulk/i,
  /\/webhook/i,
  /\/oauth\/.*token/i,
];

export function isAllowlistedReadOnlyRequest(method, urlOrPath) {
  const m = String(method || "").toUpperCase();
  if (m === "GET" || m === "HEAD") return { allowed: true, reason: "read_only_get" };
  let pathname = String(urlOrPath || "");
  try {
    if (/^https?:\/\//i.test(pathname)) pathname = new URL(pathname).pathname;
  } catch {}
  pathname = pathname.split("?")[0];
  if (m === "POST") {
    for (const deny of MUTATING_PATH_DENY_PATTERNS) {
      if (deny.test(pathname)) return { allowed: false, reason: `blocked_by_denylist:${deny}` };
    }
    for (const allow of READ_ONLY_POST_PATTERNS) {
      if (allow.test(pathname)) return { allowed: true, reason: "allowlisted_readonly_search_post" };
    }
    return { allowed: false, reason: `post_not_in_readonly_allowlist:${pathname}` };
  }
  return { allowed: false, reason: `mutating_method_blocked:${m}` };
}

export class ReadOnlyViolationError extends Error {
  constructor(method, url, reason) {
    super(`Read-only guard blocked ${String(method).toUpperCase()} ${url} (${reason})`);
    this.name = "ReadOnlyViolationError";
    this.method = String(method).toUpperCase();
    this.url = String(url);
    this.reason = reason;
  }
}

export function normalizeExportedId(doc, fallbackPrefix = "exp") {
  const raw = doc?.id || doc?._id || doc?.uuid || doc?.key;
  if (raw && String(raw).trim()) return String(raw).trim();
  const rnd = Math.random().toString(36).slice(2, 12);
  return `${fallbackPrefix}_${Date.now().toString(36)}_${rnd}`;
}
