#!/usr/bin/env node
// Side-by-side behavioral parity & benchmark verifier: Blood native binary vs Node.js reference.
import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { promisify } from "node:util";
const execFileAsync = promisify(execFile);
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const REPO_ROOT = resolve(import.meta.dirname, "..");
const NODE_BIN = join(REPO_ROOT, "bin", "ghl-export.mjs");
const BLOOD_BIN = process.env.BLOOD_BIN || join(REPO_ROOT, "ghl-export");
const BENCH_RUNS = Number(process.env.BENCH_RUNS || 5);

function listenServer(handler) {
  return new Promise((resolvePromise, reject) => {
    const server = http.createServer(handler);
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolvePromise({
        server,
        url: `http://127.0.0.1:${addr.port}`,
        close: () => new Promise((done) => server.close(() => done())),
      });
    });
  });
}

function readJsonBody(req) {
  return new Promise((resolvePromise) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      try { resolvePromise(raw ? JSON.parse(raw) : {}); } catch { resolvePromise({}); }
    });
  });
}

async function startMockServer() {
  const LOCATION_ID = "loc_standalone_test_1";
  const COMPANY_ID = "cmp_standalone_test_1";
  const PIT = "pit-test-standalone-token-0001";
  const PNG_ATTACHMENT = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04]);
  const PNG_BROCHURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x0a, 0x0b, 0x0c, 0x0d]);
  const nowIso = new Date().toISOString();
  const apptMs = Date.now() + 3600 * 1000;
  const apptStartIso = new Date(apptMs).toISOString();
  const apptEndIso = new Date(apptMs + 1800 * 1000).toISOString();

  let baseUrl = "";
  let mutatingHits = 0;

  const mock = await listenServer(async (req, res) => {
    const method = String(req.method || "GET").toUpperCase();
    const u = new URL(req.url, baseUrl || "http://127.0.0.1");
    const pathname = u.pathname;
    if (!["GET", "HEAD", "POST"].includes(method)) mutatingHits += 1;

    const json = (status, payload) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    };

    if (method === "GET" && pathname === `/locations/${LOCATION_ID}`) {
      return json(200, {
        location: {
          id: LOCATION_ID, companyId: COMPANY_ID, name: "Standalone Dental Clinic",
          email: "ops@standalone.example", phone: "+15550101000",
          city: "Austin", state: "TX", country: "US", timezone: "America/Chicago",
        },
      });
    }
    if (method === "GET" && pathname === "/users/") {
      return json(200, {
        users: [{
          id: "usr_1", name: "Jordan Lee", firstName: "Jordan", lastName: "Lee",
          email: "jordan@standalone.example",
          roles: { type: "location", role: "admin", locationIds: [LOCATION_ID] },
        }],
      });
    }
    if (method === "GET" && pathname === `/locations/${LOCATION_ID}/tags`) {
      return json(200, { tags: [{ id: "tag_1", name: "vip", locationId: LOCATION_ID }] });
    }
    if (method === "POST" && pathname === "/contacts/search/2") {
      const body = await readJsonBody(req);
      if ((body.page || 1) > 1) return json(200, { contacts: [], total: 2 });
      return json(200, {
        contacts: [
          { id: "cnt_1", locationId: LOCATION_ID, firstName: "Maya", lastName: "Patel", name: "Maya Patel", email: "maya@example.com", phone: "+15550102001", companyName: "Bright Smile LLC", source: "web_form", tags: ["vip"], dateAdded: nowIso },
          { id: "cnt_2", locationId: LOCATION_ID, firstName: "Liam", lastName: "Brooks", name: "Liam Brooks", email: "liam@example.com", phone: "+15550102002", companyName: "Oak Dental", source: "referral", tags: [], dateAdded: nowIso },
        ],
        total: 2,
      });
    }
    if (method === "GET" && pathname === "/contacts/cnt_1") {
      return json(200, { contact: { id: "cnt_1", locationId: LOCATION_ID, firstName: "Maya", lastName: "Patel", email: "maya@example.com", phone: "+15550102001", companyName: "Bright Smile LLC", source: "web_form", tags: ["vip"] } });
    }
    if (method === "GET" && pathname === "/contacts/cnt_2") {
      return json(200, { contact: { id: "cnt_2", locationId: LOCATION_ID, firstName: "Liam", lastName: "Brooks", email: "liam@example.com", phone: "+15550102002", companyName: "Oak Dental", source: "referral" } });
    }
    if (method === "GET" && pathname === "/contacts/cnt_1/notes") {
      return json(200, { notes: [{ id: "note_1", contactId: "cnt_1", userId: "usr_1", body: "Requested whitening quote", dateAdded: nowIso }] });
    }
    if (method === "GET" && pathname === "/contacts/cnt_1/tasks") {
      return json(200, { tasks: [{ id: "task_1", contactId: "cnt_1", assignedTo: "usr_1", title: "Send follow-up SMS", body: "Confirm Tuesday slot", dueDate: apptStartIso, completed: false }] });
    }
    if (method === "GET" && (pathname === "/contacts/cnt_2/notes" || pathname === "/contacts/cnt_2/tasks")) {
      return json(200, { notes: [], tasks: [] });
    }
    if (method === "GET" && pathname === "/opportunities/pipelines") {
      return json(200, { pipelines: [{ id: "pipe_1", locationId: LOCATION_ID, name: "New Patient Pipeline", stages: [{ id: "stg_1", name: "Lead", position: 0 }, { id: "stg_2", name: "Booked", position: 1 }] }] });
    }
    if (method === "POST" && pathname === "/opportunities/search") {
      const body = await readJsonBody(req);
      if ((body.page || 1) > 1) return json(200, { opportunities: [], meta: { total: 1 } });
      return json(200, { opportunities: [{ id: "opp_1", locationId: LOCATION_ID, pipelineId: "pipe_1", pipelineStageId: "stg_2", contactId: "cnt_1", name: "Maya Invisalign Consult", status: "open", monetaryValue: 3500, assignedTo: "usr_1", createdAt: nowIso }], meta: { total: 1 } });
    }
    if (method === "GET" && pathname === "/conversations/search") {
      return json(200, { conversations: [{ id: "conv_1", locationId: LOCATION_ID, contactId: "cnt_1", type: "TYPE_SMS", lastMessageBody: "See attached smile photo", lastMessageDate: nowIso, unreadCount: 1 }], total: 1 });
    }
    if (method === "GET" && pathname === "/conversations/conv_1/messages") {
      return json(200, {
        messages: {
          messages: [{ id: "msg_1", conversationId: "conv_1", locationId: LOCATION_ID, contactId: "cnt_1", direction: "inbound", messageType: "TYPE_SMS", body: "See attached smile photo", attachments: [`${baseUrl}/media/attachment.png`], dateAdded: nowIso }],
          nextPage: false,
        },
      });
    }
    if (method === "GET" && pathname === "/calendars/") {
      return json(200, { calendars: [{ id: "cal_1", locationId: LOCATION_ID, name: "Consult Calendar", calendarType: "round_robin", slotDuration: 30 }] });
    }
    if (method === "GET" && pathname === "/calendars/events") {
      const startTime = Number(u.searchParams.get("startTime") || 0);
      const endTime = Number(u.searchParams.get("endTime") || 0);
      if (apptMs >= startTime && apptMs < endTime) {
        return json(200, { events: [{ id: "appt_1", locationId: LOCATION_ID, calendarId: "cal_1", contactId: "cnt_1", title: "Maya Consult", appointmentStatus: "confirmed", startTime: apptStartIso, endTime: apptEndIso }] });
      }
      return json(200, { events: [] });
    }
    if (method === "GET" && pathname === "/workflows/") {
      return json(200, { workflows: [{ id: "wf_1", locationId: LOCATION_ID, name: "New Lead Follow-up", status: "published", version: 2 }] });
    }
    if (method === "GET" && pathname === `/workflow/${LOCATION_ID}/wf_1`) {
      return json(200, { workflow: { id: "wf_1", locationId: LOCATION_ID, name: "New Lead Follow-up", status: "published", fileUrl: `${baseUrl}/signed/wf_1.json` } });
    }
    if (method === "GET" && pathname === "/signed/wf_1.json") {
      return json(200, {
        templates: [
          { id: "step_trigger", order: 0, type: "form_submitted_trigger", isTrigger: true, name: "Form Submitted" },
          { id: "step_wait", order: 1, type: "wait", name: "Wait 5m", attributes: { minutes: 5 } },
          { id: "step_sms", order: 2, type: "send_sms", name: "Send Welcome SMS", attributes: { body: "Hi!" } },
        ],
      });
    }
    if (method === "GET" && pathname === "/forms/") {
      return json(200, { forms: [{ id: "form_1", locationId: LOCATION_ID, name: "Consult Intake Form", fields: [{ id: "f_email", name: "email", type: "EMAIL" }] }] });
    }
    if (method === "GET" && pathname === "/forms/submissions") {
      if (Number(u.searchParams.get("page") || 1) > 1) return json(200, { submissions: [] });
      return json(200, { submissions: [{ id: "fsub_1", formId: "form_1", contactId: "cnt_1", locationId: LOCATION_ID, name: "Maya Patel", email: "maya@example.com", others: { service: "whitening" }, createdAt: nowIso }] });
    }
    if (method === "GET" && pathname === "/invoices/") {
      if (Number(u.searchParams.get("offset") || 0) > 0) return json(200, { invoices: [] });
      return json(200, { invoices: [{ _id: "inv_1", altId: LOCATION_ID, invoiceNumber: "INV-1001", name: "Whitening Deposit", status: "sent", currency: "USD", total: 250, amountDue: 250, contactDetails: { id: "cnt_1", name: "Maya Patel", email: "maya@example.com" }, createdAt: nowIso }] });
    }
    if (method === "GET" && pathname === "/medias/files") {
      if (u.searchParams.get("type") === "file" && Number(u.searchParams.get("offset") || 0) === 0) {
        return json(200, { files: [{ id: "med_1", locationId: LOCATION_ID, name: "brochure.png", url: `${baseUrl}/media/brochure.png`, contentType: "image/png", size: PNG_BROCHURE.length }] });
      }
      return json(200, { files: [] });
    }
    if (method === "GET" && pathname === "/media/attachment.png") {
      res.writeHead(200, { "content-type": "image/png" });
      return res.end(PNG_ATTACHMENT);
    }
    if (method === "GET" && pathname === "/media/brochure.png") {
      res.writeHead(200, { "content-type": "image/png" });
      return res.end(PNG_BROCHURE);
    }
    return json(404, { message: "Not found" });
  });

  baseUrl = mock.url;
  return { mock, baseUrl, LOCATION_ID, COMPANY_ID, PIT, PNG_ATTACHMENT, PNG_BROCHURE, getMutatingHits: () => mutatingHits };
}

function inspectBundle(outDir, baseUrl, LOCATION_ID, COMPANY_ID, PIT, PNG_ATTACHMENT, PNG_BROCHURE) {
  const dbPath = join(outDir, "export.sqlite");
  assert.ok(existsSync(dbPath), `missing ${dbPath}`);
  assert.ok(existsSync(join(outDir, "checkpoint.sqlite")), "missing checkpoint.sqlite");
  assert.ok(existsSync(join(outDir, "export-audit.jsonl")), "missing export-audit.jsonl");
  assert.ok(existsSync(join(outDir, "manifest.json")), "missing manifest.json");
  assert.ok(existsSync(join(outDir, "postgres", "schema.sql")), "missing postgres/schema.sql");
  assert.ok(existsSync(join(outDir, "postgres", "data.sql")), "missing postgres/data.sql");
  assert.ok(existsSync(join(outDir, "media", "index.json")), "missing media/index.json");

  const auditText = readFileSync(join(outDir, "export-audit.jsonl"), "utf8");
  assert.equal(auditText.includes(PIT), false, "PIT leaked into export-audit.jsonl!");

  const manifest = JSON.parse(readFileSync(join(outDir, "manifest.json"), "utf8"));
  assert.equal(manifest.audit.mutatingRequests, 0);
  assert.equal(manifest.sql.fkViolations, 0);
  assert.equal(manifest.verify?.ok, true);

  const expectedPgSchema = readFileSync(join(REPO_ROOT, "src/sql/postgres-schema.sql"), "utf8");
  assert.equal(readFileSync(join(outDir, "postgres", "schema.sql"), "utf8"), expectedPgSchema, "postgres/schema.sql mismatch");

  const pgData = readFileSync(join(outDir, "postgres", "data.sql"), "utf8");
  assert.match(pgData, /^-- Generated by ghl-export/m);
  assert.match(pgData, /^BEGIN;/m);
  assert.match(pgData, /^COMMIT;/m);
  assert.match(pgData, /INSERT INTO "contacts"/);

  const mediaIndex = JSON.parse(readFileSync(join(outDir, "media", "index.json"), "utf8"));
  const attUrl = `${baseUrl}/media/attachment.png`;
  const brochureUrl = `${baseUrl}/media/brochure.png`;
  assert.ok(mediaIndex[attUrl], "missing attachment in media/index.json");
  assert.ok(mediaIndex[brochureUrl], "missing brochure in media/index.json");
  assert.equal(mediaIndex[attUrl].sha256, createHash("sha256").update(PNG_ATTACHMENT).digest("hex"));
  assert.equal(mediaIndex[brochureUrl].sha256, createHash("sha256").update(PNG_BROCHURE).digest("hex"));
  assert.deepEqual(readFileSync(join(outDir, mediaIndex[attUrl].localPath)), PNG_ATTACHMENT);
  assert.deepEqual(readFileSync(join(outDir, mediaIndex[brochureUrl].localPath)), PNG_BROCHURE);

  const db = new DatabaseSync(dbPath);
  try {
    const ic = db.prepare("PRAGMA integrity_check").all();
    assert.equal(ic[0].integrity_check, "ok");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);

    const expectedCounts = {
      locations: 1, users: 1, contacts: 2, tags: 1, contact_tags: 1,
      contact_notes: 1, contact_tasks: 1, pipelines: 1, pipeline_stages: 2,
      opportunities: 1, conversations: 1, messages: 1, calendars: 1, appointments: 1,
      workflows: 1, forms: 1, form_submissions: 1, invoices: 1, media_files: 1,
    };
    const actualCounts = {};
    actualCounts.companies = Number(db.prepare(`SELECT COUNT(*) AS n FROM "companies"`).get().n);
    assert.ok(actualCounts.companies >= 1, `${outDir}: companies expected >= 1, got ${actualCounts.companies}`);
    for (const [tbl, exp] of Object.entries(expectedCounts)) {
      const n = Number(db.prepare(`SELECT COUNT(*) AS n FROM "${tbl}"`).get().n);
      actualCounts[tbl] = n;
      assert.equal(n, exp, `${outDir}: table ${tbl} expected ${exp}, got ${n}`);
    }

    const wfRow = db.prepare("SELECT nodes_json, edges_json FROM workflows WHERE id = 'wf_1'").get();
    assert.equal(JSON.parse(wfRow.nodes_json).length, 3);
    assert.equal(JSON.parse(wfRow.edges_json).length, 2);

    const medPayload = JSON.parse(db.prepare("SELECT payload_json FROM media_files WHERE id = 'med_1'").get().payload_json);
    assert.equal(medPayload.localPath, mediaIndex[brochureUrl].localPath);

    const msgPayload = JSON.parse(db.prepare("SELECT payload_json FROM messages WHERE id = 'msg_1'").get().payload_json);
    assert.deepEqual(msgPayload.localAttachments, [mediaIndex[attUrl].localPath]);

    const kpis = db.prepare("SELECT * FROM v_location_kpis WHERE location_id = ?").get(LOCATION_ID);
    assert.equal(Number(kpis.total_contacts), 2);
    assert.equal(Number(kpis.total_opportunities), 1);

    const ftsCount = Number(db.prepare("SELECT COUNT(*) AS n FROM contacts_fts").get().n);
    assert.equal(ftsCount, 2);
    const ftsRows = db.prepare("SELECT contact_id FROM contacts_fts WHERE contacts_fts MATCH ?").all("\"Maya\"*");
    assert.equal(ftsRows.length, 1);
    assert.equal(ftsRows[0].contact_id, "cnt_1");

    const uiDef = JSON.parse(db.prepare("SELECT v FROM kv WHERE k = 'ui_default_location'").get().v);
    assert.equal(uiDef, LOCATION_ID);
    const uiPit = JSON.parse(db.prepare("SELECT v FROM kv WHERE k = ?").get(`ui_pit:${LOCATION_ID}`).v);
    assert.match(String(uiPit), /^pit-[0-9a-f-]{36}$/i);

    const compPrincipal = JSON.parse(db.prepare("SELECT data FROM doc_principals WHERE id = ?").get(COMPANY_ID).data);
    const locPrincipal = JSON.parse(db.prepare("SELECT data FROM doc_principals WHERE id = ?").get(LOCATION_ID).data);
    assert.equal(compPrincipal.kind, "company");
    assert.equal(locPrincipal.kind, "location");
    assert.equal(locPrincipal.parentId, COMPANY_ID);

    return { counts: actualCounts, manifest };
  } finally {
    db.close();
  }
}

async function main() {
  assert.ok(existsSync(BLOOD_BIN), `Blood binary not found at ${BLOOD_BIN}`);
  const workDir = mkdtempSync(join(tmpdir(), "ghl-parity-"));
  const { mock, baseUrl, LOCATION_ID, COMPANY_ID, PIT, PNG_ATTACHMENT, PNG_BROCHURE, getMutatingHits } = await startMockServer();

  try {
    // 1. CLI flag + symlink tests on Blood binary
    const helpOut = execFileSync(BLOOD_BIN, ["--help"], { encoding: "utf8" });
    assert.match(helpOut, /Usage: ghl-export \[options\]/);
    const symPath = join(workDir, "ghl-export-link");
    symlinkSync(BLOOD_BIN, symPath);
    const symHelp = execFileSync(symPath, ["--help"], { encoding: "utf8" });
    assert.match(symHelp, /Usage: ghl-export \[options\]/);

    assert.throws(
      () => execFileSync(BLOOD_BIN, ["--out", join(workDir, "x")], { encoding: "utf8", stdio: "pipe" }),
      (err) => err.status === 1 && /--location <id> is required/.test(String(err.stderr)),
    );
    assert.throws(
      () => execFileSync(BLOOD_BIN, ["--location", "loc_1"], { encoding: "utf8", stdio: "pipe" }),
      (err) => err.status === 1 && /--out <dir> is required/.test(String(err.stderr)),
    );

    // 2. Full Node.js vs Blood E2E export parity
    const commonArgs = [
      "--base-url", baseUrl,
      "--pit", PIT,
      "--location", LOCATION_ID,
      "--company", COMPANY_ID,
      "--concurrency", "6",
      "--verify",
      "--quiet",
    ];

    const outNode = join(workDir, "out-node");
    const outBlood = join(workDir, "out-blood");

    const tNode0 = performance.now();
    const { stdout: nodeStdout } = await execFileAsync(process.execPath, [NODE_BIN, ...commonArgs, "--out", outNode], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    const nodeMs = performance.now() - tNode0;

    const tBlood0 = performance.now();
    const { stdout: bloodStdout } = await execFileAsync(BLOOD_BIN, [...commonArgs, "--out", outBlood], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    const bloodMs = performance.now() - tBlood0;

    const nodeSummary = JSON.parse(nodeStdout);
    const bloodSummary = JSON.parse(bloodStdout);
    assert.equal(nodeSummary.ok, true);
    assert.equal(bloodSummary.ok, true);
    assert.equal(bloodSummary.mutatingRequests, 0);
    assert.equal(bloodSummary.fkViolations, 0);
    assert.equal(bloodSummary.mediaDownloaded, nodeSummary.mediaDownloaded);

    const nodeRes = inspectBundle(outNode, baseUrl, LOCATION_ID, COMPANY_ID, PIT, PNG_ATTACHMENT, PNG_BROCHURE);
    const bloodRes = inspectBundle(outBlood, baseUrl, LOCATION_ID, COMPANY_ID, PIT, PNG_ATTACHMENT, PNG_BROCHURE);
    assert.deepEqual(bloodRes.counts, nodeRes.counts);

    // Verify 0700 mode on output dir
    const mode = statSync(outBlood).mode & 0o777;
    assert.equal(mode, 0o700, `expected mode 0700 on outDir, got 0${mode.toString(8)}`);
    const manifestMode = statSync(join(outBlood, "manifest.json")).mode & 0o777;
    assert.equal(manifestMode, 0o600, `expected mode 0600 on manifest.json, got 0${manifestMode.toString(8)}`);

    // 3. Verify --resume idempotency on Blood binary
    const { stdout: resumeStdout } = await execFileAsync(BLOOD_BIN, [...commonArgs, "--out", outBlood, "--resume"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
    const resumeSummary = JSON.parse(resumeStdout);
    assert.equal(resumeSummary.ok, true);
    assert.equal(resumeSummary.mutatingRequests, 0);
    assert.equal(resumeSummary.fkViolations, 0);
    inspectBundle(outBlood, baseUrl, LOCATION_ID, COMPANY_ID, PIT, PNG_ATTACHMENT, PNG_BROCHURE);

    // 4. Multi-run wall-clock benchmark (Node vs Blood)
    const nodeTimes = [];
    const bloodTimes = [];
    const nodeHelpTimes = [];
    const bloodHelpTimes = [];
    for (let i = 0; i < BENCH_RUNS; i++) {
      const h0 = performance.now();
      await execFileAsync(process.execPath, [NODE_BIN, "--help"]);
      nodeHelpTimes.push(performance.now() - h0);

      const h1 = performance.now();
      await execFileAsync(BLOOD_BIN, ["--help"]);
      bloodHelpTimes.push(performance.now() - h1);

      const dN = join(workDir, `bench-node-${i}`);
      const dB = join(workDir, `bench-blood-${i}`);
      const t0 = performance.now();
      await execFileAsync(process.execPath, [NODE_BIN, ...commonArgs, "--out", dN], { maxBuffer: 16 * 1024 * 1024 });
      nodeTimes.push(performance.now() - t0);

      const t1 = performance.now();
      await execFileAsync(BLOOD_BIN, [...commonArgs, "--out", dB], { maxBuffer: 16 * 1024 * 1024 });
      bloodTimes.push(performance.now() - t1);
    }

    assert.equal(getMutatingHits(), 0, "Mock server received mutating requests!");

    const median = (arr) => {
      const s = [...arr].sort((a, b) => a - b);
      return Number(s[Math.floor(s.length / 2)].toFixed(2));
    };

    const report = {
      ok: true,
      binaryPath: BLOOD_BIN,
      binarySizeBytes: statSync(BLOOD_BIN).size,
      parityTablesVerified: Object.keys(bloodRes.counts).length,
      mutatingServerHits: getMutatingHits(),
      firstRunMs: { node: Number(nodeMs.toFixed(2)), blood: Number(bloodMs.toFixed(2)) },
      benchRuns: BENCH_RUNS,
      startupHelpMedianMs: { node: median(nodeHelpTimes), blood: median(bloodHelpTimes) },
      fullExportMedianMs: { node: median(nodeTimes), blood: median(bloodTimes) },
      speedup: {
        startup: Number((median(nodeHelpTimes) / Math.max(0.1, median(bloodHelpTimes))).toFixed(2)),
        fullExport: Number((median(nodeTimes) / Math.max(0.1, median(bloodTimes))).toFixed(2)),
      },
    };
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await mock.close();
    rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
