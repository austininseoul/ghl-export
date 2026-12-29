import fs from "node:fs";
import net from "node:net";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { DEFAULT_API_VERSION } from "./contract.mjs";

const PLAYWRIGHT_CORE_PATH = process.env.PLAYWRIGHT_CORE_PATH;
const VULTURE_BIN = process.env.VULTURE_BIN || "vulture";

function readSessionFile(sessionPath) {
  if (!sessionPath) return null;
  try {
    const raw = fs.readFileSync(sessionPath, "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function decodeJwtPayload(token) {
  if (!token || typeof token !== "string") return null;
  const cleaned = token.replace(/^Bearer\s+/i, "").trim();
  const parts = cleaned.split(".");
  if (parts.length < 2) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
  } catch {
    return null;
  }
}

function normalizeLowerHeaders(headers) {
  const out = {};
  if (!headers || typeof headers !== "object") return out;
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      out[String(k).toLowerCase()] = String(v);
    }
  }
  return out;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = addr && typeof addr === "object" ? addr.port : 0;
      srv.close((err) => {
        if (err) reject(err);
        else resolve(port);
      });
    });
  });
}

function waitForPort(port, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    function attempt() {
      const sock = net.createConnection({ host: "127.0.0.1", port });
      sock.once("connect", () => {
        sock.destroy();
        resolve(true);
      });
      sock.once("error", () => {
        sock.destroy();
        if (Date.now() >= deadline) {
          reject(new Error(`Timed out waiting for port ${port}`));
        } else {
          setTimeout(attempt, 150);
        }
      });
    }
    attempt();
  });
}

async function loadPlaywrightCore() {
  try {
    const mod = await import(
      PLAYWRIGHT_CORE_PATH ? pathToFileURL(PLAYWRIGHT_CORE_PATH).href : "playwright-core"
    );
    return mod.default || mod;
  } catch {
    return null;
  }
}

export function createAuthKeeper({
  sessionPath = null,
  pitToken = null,
  apiVersion = DEFAULT_API_VERSION,
  locationId = null,
  vultureRefresh = false,
} = {}) {
  const sessionData = readSessionFile(sessionPath);
  const currentHeaders = normalizeLowerHeaders(sessionData?.headers);

  const mode = pitToken ? "pit" : sessionData ? "session" : "none";

  function extractCompanyId() {
    if (sessionData?.companyId) return String(sessionData.companyId);
    const payload =
      decodeJwtPayload(currentHeaders.authorization) ||
      decodeJwtPayload(currentHeaders["token-id"]) ||
      decodeJwtPayload(pitToken);
    if (payload?.companyId) return String(payload.companyId);
    if (payload?.company_id) return String(payload.company_id);
    return null;
  }

  function extractLocationId() {
    if (locationId) return String(locationId);
    if (sessionData?.locationId) return String(sessionData.locationId);
    const payload =
      decodeJwtPayload(currentHeaders.authorization) ||
      decodeJwtPayload(currentHeaders["token-id"]) ||
      decodeJwtPayload(pitToken);
    if (payload?.locationId) return String(payload.locationId);
    if (payload?.location_id) return String(payload.location_id);
    if (payload?.activeLocation) return String(payload.activeLocation);
    return null;
  }

  function getHeaders() {
    if (mode === "pit") {
      return {
        authorization: `Bearer ${pitToken}`,
        version: apiVersion,
        accept: "application/json",
      };
    }
    if (mode === "session") {
      const headers = {
        version: currentHeaders.version || apiVersion,
        channel: currentHeaders.channel || "APP",
        source: currentHeaders.source || "WEB_USER",
        origin: "https://app.gohighlevel.com",
        referer: "https://app.gohighlevel.com/",
        accept: "application/json",
      };
      if (currentHeaders["token-id"]) {
        headers["token-id"] = currentHeaders["token-id"];
      }
      if (currentHeaders.authorization) {
        headers.authorization = currentHeaders.authorization;
      }
      return headers;
    }
    return {
      version: apiVersion,
      accept: "application/json",
    };
  }

  async function refresh() {
    if (!vultureRefresh || mode !== "session" || !sessionData) {
      return false;
    }
    const hasCookies = Array.isArray(sessionData.cookies) && sessionData.cookies.length > 0;
    const hasLocalStorage =
      sessionData.localStorage &&
      typeof sessionData.localStorage === "object" &&
      Object.keys(sessionData.localStorage).length > 0;
    if (!hasCookies && !hasLocalStorage) {
      return false;
    }

    const effectiveLocationId = extractLocationId();
    if (!effectiveLocationId) {
      return false;
    }

    const pw = await loadPlaywrightCore();
    if (!pw || !pw.chromium) {
      return false;
    }

    let vultureProc = null;
    let browser = null;

    try {
      const port = await getFreePort();
      vultureProc = spawn(VULTURE_BIN, ["serve", "--port", String(port), "--realtime"], {
        stdio: "ignore",
      });

      const spawnFailed = new Promise((resolve) => {
        vultureProc.once("error", () => resolve(true));
      });
      const ready = await Promise.race([
        waitForPort(port, 8000).then(() => true),
        spawnFailed.then(() => false),
      ]);
      if (!ready) {
        return false;
      }

      browser = await pw.chromium.connectOverCDP(`http://127.0.0.1:${port}`);
      const context = browser.contexts()[0] || (await browser.newContext());

      if (hasCookies) {
        try {
          await context.addCookies(sessionData.cookies);
        } catch {
          // Continue even if some cookies fail validation
        }
      }

      const page = await context.newPage();

      await page.addInitScript(
        (lsData) => {
          try {
            if (
              lsData &&
              typeof lsData === "object" &&
              window.location.hostname.endsWith("gohighlevel.com")
            ) {
              for (const [k, v] of Object.entries(lsData)) {
                window.localStorage.setItem(k, String(v));
              }
            }
          } catch {}

          // Defense-in-depth JS write blocker
          const origFetch = window.fetch;
          if (typeof origFetch === "function") {
            window.fetch = function (input, init) {
              const method = String((init && init.method) || "GET").toUpperCase();
              if (method !== "GET" && method !== "HEAD" && method !== "OPTIONS") {
                return Promise.reject(new Error(`Blocked mutating fetch ${method}`));
              }
              return origFetch.call(this, input, init);
            };
          }
          const origOpen = XMLHttpRequest.prototype.open;
          XMLHttpRequest.prototype.open = function (method, ...rest) {
            const m = String(method || "GET").toUpperCase();
            if (m !== "GET" && m !== "HEAD" && m !== "OPTIONS") {
              throw new Error(`Blocked mutating XHR ${m}`);
            }
            return origOpen.call(this, method, ...rest);
          };
        },
        hasLocalStorage ? sessionData.localStorage : null
      );

      let capturedTokenId = null;
      let capturedAuth = null;

      page.on("request", (req) => {
        try {
          const url = req.url();
          if (url.includes("leadconnectorhq.com") || url.includes("gohighlevel.com")) {
            const reqHeaders = req.headers();
            if (reqHeaders["token-id"]) {
              capturedTokenId = reqHeaders["token-id"];
            }
            if (reqHeaders.authorization) {
              capturedAuth = reqHeaders.authorization;
            }
          }
        } catch {}
      });

      const dashboardUrl = `https://app.gohighlevel.com/v2/location/${encodeURIComponent(
        effectiveLocationId
      )}/dashboard`;

      await page.goto(dashboardUrl, { waitUntil: "domcontentloaded", timeout: 25_000 });

      const deadline = Date.now() + 10_000;
      while (!capturedTokenId && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 250));
      }

      await page.close().catch(() => {});

      if (capturedTokenId) {
        currentHeaders["token-id"] = capturedTokenId;
        if (capturedAuth) {
          currentHeaders.authorization = capturedAuth;
        }
        return true;
      }
      return false;
    } catch {
      return false;
    } finally {
      if (browser) {
        await browser.close().catch(() => {});
      }
      if (vultureProc && !vultureProc.killed) {
        try {
          vultureProc.kill("SIGTERM");
        } catch {}
      }
    }
  }

  return {
    getHeaders,
    getMode() {
      return mode;
    },
    getLocationId() {
      return extractLocationId();
    },
    getCompanyId() {
      return extractCompanyId();
    },
    refresh,
  };
}
