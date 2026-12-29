import { createHash } from "node:crypto";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { extname, join, posix } from "node:path";

const DEFAULT_CONCURRENCY = 12;
const DEFAULT_MAX_FILE_BYTES = 100 * 1024 * 1024;

const CONTENT_TYPE_TO_EXT = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "image/x-icon": "ico",
  "image/vnd.microsoft.icon": "ico",
  "image/bmp": "bmp",
  "image/tiff": "tiff",
  "image/avif": "avif",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/webm": "webm",
  "audio/flac": "flac",
  "audio/aac": "aac",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-msvideo": "avi",
  "video/mpeg": "mpeg",
  "application/pdf": "pdf",
  "application/json": "json",
  "text/plain": "txt",
  "text/csv": "csv",
  "text/html": "html",
  "text/css": "css",
  "text/javascript": "js",
  "application/javascript": "js",
  "application/xml": "xml",
  "text/xml": "xml",
  "application/zip": "zip",
  "application/gzip": "gz",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "font/woff": "woff",
  "font/woff2": "woff2",
  "font/ttf": "ttf",
  "font/otf": "otf",
};

function sanitizeExt(raw) {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/^\.+/, "")
    .replace(/[^a-z0-9]/g, "");
  if (cleaned.length >= 1 && cleaned.length <= 8) return cleaned;
  return "";
}

function resolveExtension(contentType, url) {
  const mime = String(contentType || "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  if (mime && CONTENT_TYPE_TO_EXT[mime]) {
    return CONTENT_TYPE_TO_EXT[mime];
  }
  try {
    const parsed = new URL(url);
    const fromUrl = sanitizeExt(extname(parsed.pathname));
    if (fromUrl) return fromUrl;
  } catch {
    // Fall through to default extension.
  }
  if (mime === "application/octet-stream" || !mime) {
    return "bin";
  }
  const subtype = mime.split("/")[1]?.split("+")[0] || "";
  return sanitizeExt(subtype) || "bin";
}

function normalizeQueueItem(item) {
  if (typeof item === "string") {
    const url = item.trim();
    return url ? { url, kind: "media", collection: null, recordId: null } : null;
  }
  if (!item || typeof item !== "object") return null;
  const url = String(item.url || "").trim();
  if (!url) return null;
  return {
    url,
    kind: item.kind ?? "media",
    collection: item.collection ?? null,
    recordId: item.recordId ?? null,
  };
}

function extractBinaryResult(res) {
  if (!res) throw new Error("Empty response from downloadBinary");
  if (Buffer.isBuffer(res)) {
    return { bytes: res, contentType: "application/octet-stream" };
  }
  if (res instanceof Uint8Array) {
    return { bytes: Buffer.from(res.buffer, res.byteOffset, res.byteLength), contentType: "application/octet-stream" };
  }
  if (res instanceof ArrayBuffer) {
    return { bytes: Buffer.from(res), contentType: "application/octet-stream" };
  }
  const raw = res.buffer ?? res.data ?? res.bytes ?? res.body;
  let bytes;
  if (Buffer.isBuffer(raw)) {
    bytes = raw;
  } else if (raw instanceof Uint8Array) {
    bytes = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
  } else if (raw instanceof ArrayBuffer) {
    bytes = Buffer.from(raw);
  } else if (typeof raw === "string") {
    bytes = Buffer.from(raw);
  } else {
    throw new Error("Unsupported binary payload returned by downloadBinary");
  }
  let contentType = res.contentType ?? res.mimeType ?? "";
  if (!contentType && res.headers) {
    if (typeof res.headers.get === "function") {
      contentType = res.headers.get("content-type") || "";
    } else {
      contentType = res.headers["content-type"] || res.headers["Content-Type"] || "";
    }
  }
  return { bytes, contentType: String(contentType || "").trim() };
}

function atomicWriteFile(filePath, data) {
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}`;
  writeFileSync(tmpPath, data);
  renameSync(tmpPath, filePath);
}

export async function downloadQueuedMedia({
  client,
  queue = [],
  outDir,
  concurrency = DEFAULT_CONCURRENCY,
  maxFileBytes = DEFAULT_MAX_FILE_BYTES,
  log,
}) {
  if (!client || typeof client.downloadBinary !== "function") {
    throw new Error("downloadQueuedMedia requires a client with downloadBinary(url)");
  }
  if (!outDir) {
    throw new Error("downloadQueuedMedia requires outDir");
  }

  const mediaRoot = join(outDir, "media");
  mkdirSync(mediaRoot, { recursive: true });

  const uniqueByUrl = new Map();
  let deduped = 0;

  for (const rawItem of Array.isArray(queue) ? queue : []) {
    const item = normalizeQueueItem(rawItem);
    if (!item) continue;
    if (!/^https?:\/\//i.test(item.url)) continue;
    if (uniqueByUrl.has(item.url)) {
      deduped += 1;
      continue;
    }
    uniqueByUrl.set(item.url, item);
  }

  const jobs = [...uniqueByUrl.values()];
  const index = {};
  const urlToLocal = new Map();
  const items = [];
  const seenHashes = new Set();

  let downloaded = 0;
  let failed = 0;
  let totalBytes = 0;
  let cursor = 0;

  const workerCount = Math.max(1, Math.min(Number(concurrency) || DEFAULT_CONCURRENCY, jobs.length || 1));

  async function runWorker() {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= jobs.length) return;
      const job = jobs[idx];

      try {
        const res = await client.downloadBinary(job.url);
        const { bytes, contentType } = extractBinaryResult(res);

        if (bytes.byteLength > maxFileBytes) {
          failed += 1;
          log?.(`Skipping oversized media (${bytes.byteLength} > ${maxFileBytes} bytes): ${job.url}`);
          continue;
        }

        const sha256 = createHash("sha256").update(bytes).digest("hex");
        const prefix = sha256.slice(0, 2);
        const ext = resolveExtension(contentType, job.url);
        const shardDir = join(mediaRoot, prefix);
        mkdirSync(shardDir, { recursive: true });

        const fileName = `${sha256}.${ext}`;
        const absPath = join(shardDir, fileName);
        const localPath = posix.join("media", prefix, fileName);

        if (existsSync(absPath)) {
          if (!seenHashes.has(sha256)) {
            seenHashes.add(sha256);
          } else {
            deduped += 1;
          }
        } else {
          atomicWriteFile(absPath, bytes);
          seenHashes.add(sha256);
        }

        const entry = {
          localPath,
          sha256,
          bytes: bytes.byteLength,
          contentType: contentType || "application/octet-stream",
          kind: job.kind,
          collection: job.collection,
          recordId: job.recordId,
        };

        index[job.url] = entry;
        urlToLocal.set(job.url, localPath);
        items.push({ url: job.url, ...entry });
        downloaded += 1;
        totalBytes += bytes.byteLength;
      } catch (err) {
        failed += 1;
        log?.(`Media download failed for ${job.url}: ${err?.message || err}`);
      }
    }
  }

  if (jobs.length > 0) {
    await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  }

  const indexPath = join(mediaRoot, "index.json");
  atomicWriteFile(indexPath, `${JSON.stringify(index, null, 2)}\n`);

  return {
    downloaded,
    deduped,
    failed,
    totalBytes,
    urlToLocal,
    items,
  };
}
