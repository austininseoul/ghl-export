import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { runGhlExport } from "../bin/ghl-export.mjs";
import { ReadOnlyViolationError } from "../src/exporter/contract.mjs";
import { createReadOnlyClient } from "../src/exporter/httpGuard.mjs";
import { createExportDb } from "../src/storage.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "..");
const BIN_PATH = join(REPO_ROOT, "bin", "ghl-export.mjs");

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
      try {
        resolvePromise(raw ? JSON.parse(raw) : {});
      } catch {
        resolvePromise({});
      }
    });
  });
}

function walkMjsFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkMjsFiles(full));
    else if (entry.isFile() && entry.name.endsWith(".mjs")) out.push(full);
  }
  return out;
}

test("read-only HTTP guard blocks all mutating methods and non-allowlisted POSTs before fetch()", async () => {
  const tmpOut = mkdtempSync(join(tmpdir(), "ghl-export-guard-"));
  const hits = [];
  const mock = await listenServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, contacts: [], opportunities: [], conversations: [] }));
  });

  try {
    const auditLogPath = join(tmpOut, "export-audit.jsonl");
    const client = createReadOnlyClient({
      baseUrl: mock.url,
      auditLogPath,
      concurrency: 4,
    });

    const blockedCases = [
      ["POST", "/contacts/"],
      ["POST", "/contacts/upsert"],
      ["POST", "/conversations/messages"],
      ["POST", "/workflows/wf_1/enroll"],
      ["POST", "/oauth/token"],
      ["PUT", "/contacts/c_1"],
      ["PATCH", "/contacts/c_1"],
      ["DELETE", "/contacts/c_1"],
    ];

    for (const [method, path] of blockedCases) {
      await assert.rejects(
        () => client.request(method, path, { body: { hello: "world" } }),
        (err) => err instanceof ReadOnlyViolationError && err.method === method,
        `Expected ${method} ${path} to throw ReadOnlyViolationError`,
      );
    }

    assert.equal(hits.length, 0, "Blocked requests must never reach the network");

    const getRes = await client.get("/locations/loc_test");
    assert.equal(getRes.status, 200);
    const headRes = await client.request("HEAD", "/locations/loc_test");
    assert.equal(headRes.status, 200);
    const postContacts = await client.postSearch("/contacts/search/2", { locationId: "loc_test" });
    assert.equal(postContacts.status, 200);
    const postOpps = await client.postSearch("/opportunities/search", { locationId: "loc_test" });
    assert.equal(postOpps.status, 200);
    const postConvos = await client.postSearch("/conversations/search", { locationId: "loc_test" });
    assert.equal(postConvos.status, 200);

    assert.equal(hits.length, 5);
    const stats = client.getStats();
    assert.equal(stats.mutatingRequests, 0);
    assert.equal(stats.blockedCount, blockedCases.length);
    assert.equal(existsSync(auditLogPath), true);
    const auditText = readFileSync(auditLogPath, "utf8");
    assert.ok(auditText.split("\n").filter(Boolean).length >= blockedCases.length + 5);
  } finally {
    await mock.close();
    rmSync(tmpOut, { recursive: true, force: true });
  }
});

test("CLI entry supports direct invocation, symlink invocation, and exits 1 on missing flags", () => {
  const tmpDir = mkdtempSync(join(tmpdir(), "ghl-export-cli-"));
  try {
    const directHelp = execFileSync(process.execPath, [BIN_PATH, "--help"], { encoding: "utf8" });
    assert.match(directHelp, /Usage: ghl-export \[options\]/);
    assert.match(directHelp, /Reopen export\.sqlite and verify 0 FK violations and table counts/);

    const linkPath = join(tmpDir, "ghl-export");
    symlinkSync(BIN_PATH, linkPath);

    const symlinkNodeHelp = execFileSync(process.execPath, [linkPath, "--help"], { encoding: "utf8" });
    assert.match(symlinkNodeHelp, /Usage: ghl-export \[options\]/);

    const symlinkDirectHelp = execFileSync(linkPath, ["--help"], { encoding: "utf8" });
    assert.match(symlinkDirectHelp, /Usage: ghl-export \[options\]/);

    assert.throws(
      () => execFileSync(process.execPath, [BIN_PATH, "--out", join(tmpDir, "out")], { encoding: "utf8", stdio: "pipe" }),
      (err) => err.status === 1 && /--location <id> is required/.test(String(err.stderr)),
    );

    assert.throws(
      () => execFileSync(process.execPath, [BIN_PATH, "--location", "loc_1"], { encoding: "utf8", stdio: "pipe" }),
      (err) => err.status === 1 && /--out <dir> is required/.test(String(err.stderr)),
    );
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("full end-to-end export against local mock GHL HTTP server + verify + resume idempotency", async () => {
  const LOCATION_ID = "loc_standalone_test_1";
  const COMPANY_ID = "cmp_standalone_test_1";
  const PIT = "pit-test-standalone-token-0001";
  const PNG_ATTACHMENT = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02, 0x03, 0x04]);
  const PNG_BROCHURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x0a, 0x0b, 0x0c, 0x0d]);
  const nowIso = new Date().toISOString();
  const apptMs = Date.now() + 3600 * 1000;
  const apptStartIso = new Date(apptMs).toISOString();
  const apptEndIso = new Date(apptMs + 1800 * 1000).toISOString();

  const tmpOut = mkdtempSync(join(tmpdir(), "ghl-export-e2e-"));
  let serverMutatingHits = 0;
  let baseUrl = "";

  const mock = await listenServer(async (req, res) => {
    const method = String(req.method || "GET").toUpperCase();
    const u = new URL(req.url, baseUrl || "http://127.0.0.1");
    const pathname = u.pathname;

    if (!["GET", "HEAD", "POST"].includes(method)) {
      serverMutatingHits += 1;
    }

    const json = (status, payload) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(payload));
    };

    if (method === "GET" && pathname === `/locations/${LOCATION_ID}`) {
      return json(200, {
        location: {
          id: LOCATION_ID,
          companyId: COMPANY_ID,
          name: "Standalone Dental Clinic",
          email: "ops@standalone.example",
          phone: "+15550101000",
          city: "Austin",
          state: "TX",
          country: "US",
          timezone: "America/Chicago",
        },
      });
    }

    if (method === "GET" && pathname === "/users/") {
      return json(200, {
        users: [
          {
            id: "usr_1",
            name: "Jordan Lee",
            firstName: "Jordan",
            lastName: "Lee",
            email: "jordan@standalone.example",
            roles: { type: "location", role: "admin", locationIds: [LOCATION_ID] },
          },
        ],
      });
    }

    if (method === "GET" && pathname === `/locations/${LOCATION_ID}/tags`) {
      return json(200, {
        tags: [{ id: "tag_1", name: "vip", locationId: LOCATION_ID }],
      });
    }

    if (method === "POST" && pathname === "/contacts/search/2") {
      const body = await readJsonBody(req);
      if ((body.page || 1) > 1) return json(200, { contacts: [], total: 2 });
      return json(200, {
        contacts: [
          {
            id: "cnt_1",
            locationId: LOCATION_ID,
            firstName: "Maya",
            lastName: "Patel",
            name: "Maya Patel",
            email: "maya@example.com",
            phone: "+15550102001",
            companyName: "Bright Smile LLC",
            source: "web_form",
            tags: ["vip"],
            dateAdded: nowIso,
          },
          {
            id: "cnt_2",
            locationId: LOCATION_ID,
            firstName: "Liam",
            lastName: "Brooks",
            name: "Liam Brooks",
            email: "liam@example.com",
            phone: "+15550102002",
            companyName: "Oak Dental",
            source: "referral",
            tags: [],
            dateAdded: nowIso,
          },
        ],
        total: 2,
      });
    }

    if (method === "GET" && pathname === "/contacts/cnt_1") {
      return json(200, {
        contact: {
          id: "cnt_1",
          locationId: LOCATION_ID,
          firstName: "Maya",
          lastName: "Patel",
          email: "maya@example.com",
          phone: "+15550102001",
          companyName: "Bright Smile LLC",
          source: "web_form",
          tags: ["vip"],
        },
      });
    }

    if (method === "GET" && pathname === "/contacts/cnt_2") {
      return json(200, {
        contact: {
          id: "cnt_2",
          locationId: LOCATION_ID,
          firstName: "Liam",
          lastName: "Brooks",
          email: "liam@example.com",
          phone: "+15550102002",
          companyName: "Oak Dental",
          source: "referral",
        },
      });
    }

    if (method === "GET" && pathname === "/contacts/cnt_1/notes") {
      return json(200, {
        notes: [
          { id: "note_1", contactId: "cnt_1", userId: "usr_1", body: "Requested whitening quote", dateAdded: nowIso },
        ],
      });
    }

    if (method === "GET" && pathname === "/contacts/cnt_1/tasks") {
      return json(200, {
        tasks: [
          {
            id: "task_1",
            contactId: "cnt_1",
            assignedTo: "usr_1",
            title: "Send follow-up SMS",
            body: "Confirm Tuesday slot",
            dueDate: apptStartIso,
            completed: false,
          },
        ],
      });
    }

    if (method === "GET" && (pathname === "/contacts/cnt_2/notes" || pathname === "/contacts/cnt_2/tasks")) {
      return json(200, { notes: [], tasks: [] });
    }

    if (method === "GET" && pathname === "/opportunities/pipelines") {
      return json(200, {
        pipelines: [
          {
            id: "pipe_1",
            locationId: LOCATION_ID,
            name: "New Patient Pipeline",
            stages: [
              { id: "stg_1", name: "Lead", position: 0 },
              { id: "stg_2", name: "Booked", position: 1 },
            ],
          },
        ],
      });
    }

    if (method === "POST" && pathname === "/opportunities/search") {
      const body = await readJsonBody(req);
      if ((body.page || 1) > 1) return json(200, { opportunities: [], meta: { total: 1 } });
      return json(200, {
        opportunities: [
          {
            id: "opp_1",
            locationId: LOCATION_ID,
            pipelineId: "pipe_1",
            pipelineStageId: "stg_2",
            contactId: "cnt_1",
            name: "Maya Invisalign Consult",
            status: "open",
            monetaryValue: 3500,
            assignedTo: "usr_1",
            createdAt: nowIso,
          },
        ],
        meta: { total: 1 },
      });
    }

    if (method === "GET" && pathname === "/conversations/search") {
      return json(200, {
        conversations: [
          {
            id: "conv_1",
            locationId: LOCATION_ID,
            contactId: "cnt_1",
            type: "TYPE_SMS",
            lastMessageBody: "See attached smile photo",
            lastMessageDate: nowIso,
            unreadCount: 1,
          },
        ],
        total: 1,
      });
    }

    if (method === "GET" && pathname === "/conversations/conv_1/messages") {
      return json(200, {
        messages: {
          messages: [
            {
              id: "msg_1",
              conversationId: "conv_1",
              locationId: LOCATION_ID,
              contactId: "cnt_1",
              direction: "inbound",
              messageType: "TYPE_SMS",
              body: "See attached smile photo",
              attachments: [`${baseUrl}/media/attachment.png`],
              dateAdded: nowIso,
            },
          ],
          nextPage: false,
        },
      });
    }

    if (method === "GET" && pathname === "/calendars/") {
      return json(200, {
        calendars: [
          {
            id: "cal_1",
            locationId: LOCATION_ID,
            name: "Consult Calendar",
            calendarType: "round_robin",
            slotDuration: 30,
          },
        ],
      });
    }

    if (method === "GET" && pathname === "/calendars/events") {
      const startTime = Number(u.searchParams.get("startTime") || 0);
      const endTime = Number(u.searchParams.get("endTime") || 0);
      if (apptMs >= startTime && apptMs < endTime) {
        return json(200, {
          events: [
            {
              id: "appt_1",
              locationId: LOCATION_ID,
              calendarId: "cal_1",
              contactId: "cnt_1",
              title: "Maya Consult",
              appointmentStatus: "confirmed",
              startTime: apptStartIso,
              endTime: apptEndIso,
            },
          ],
        });
      }
      return json(200, { events: [] });
    }

    if (method === "GET" && pathname === "/workflows/") {
      return json(200, {
        workflows: [
          {
            id: "wf_1",
            locationId: LOCATION_ID,
            name: "New Lead Follow-up",
            status: "published",
            version: 2,
          },
        ],
      });
    }

    if (method === "GET" && pathname === `/workflow/${LOCATION_ID}/wf_1`) {
      return json(200, {
        workflow: {
          id: "wf_1",
          locationId: LOCATION_ID,
          name: "New Lead Follow-up",
          status: "published",
          fileUrl: `${baseUrl}/signed/wf_1.json`,
        },
      });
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
      return json(200, {
        forms: [
          {
            id: "form_1",
            locationId: LOCATION_ID,
            name: "Consult Intake Form",
            fields: [{ id: "f_email", name: "email", type: "EMAIL" }],
          },
        ],
      });
    }

    if (method === "GET" && pathname === "/forms/submissions") {
      const page = Number(u.searchParams.get("page") || 1);
      if (page > 1) return json(200, { submissions: [] });
      return json(200, {
        submissions: [
          {
            id: "fsub_1",
            formId: "form_1",
            contactId: "cnt_1",
            locationId: LOCATION_ID,
            name: "Maya Patel",
            email: "maya@example.com",
            others: { service: "whitening" },
            createdAt: nowIso,
          },
        ],
      });
    }

    if (method === "GET" && pathname === "/invoices/") {
      const offset = Number(u.searchParams.get("offset") || 0);
      if (offset > 0) return json(200, { invoices: [] });
      return json(200, {
        invoices: [
          {
            _id: "inv_1",
            altId: LOCATION_ID,
            invoiceNumber: "INV-1001",
            name: "Whitening Deposit",
            status: "sent",
            currency: "USD",
            total: 250,
            amountDue: 250,
            contactDetails: { id: "cnt_1", name: "Maya Patel", email: "maya@example.com" },
            createdAt: nowIso,
          },
        ],
      });
    }

    if (method === "GET" && pathname === "/medias/files") {
      const type = u.searchParams.get("type");
      const offset = Number(u.searchParams.get("offset") || 0);
      if (type === "file" && offset === 0) {
        return json(200, {
          files: [
            {
              id: "med_1",
              locationId: LOCATION_ID,
              name: "brochure.png",
              url: `${baseUrl}/media/brochure.png`,
              contentType: "image/png",
              size: PNG_BROCHURE.length,
            },
          ],
        });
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

  try {
    const manifest = await runGhlExport({
      baseUrl: mock.url,
      pitToken: PIT,
      locationId: LOCATION_ID,
      companyId: COMPANY_ID,
      outDir: tmpOut,
      concurrency: 6,
      verify: true,
      quiet: true,
    });

    assert.equal(serverMutatingHits, 0);
    assert.equal(manifest.audit.mutatingRequests, 0);
    assert.equal(manifest.audit.blockedCount, 0);
    assert.equal(manifest.sql.fkViolations, 0);
    assert.equal(manifest.verify?.ok, true);
    assert.equal(manifest.media.downloaded, 2);
    assert.equal(manifest.media.failed, 0);

    const expectedArtifacts = [
      "export.sqlite",
      "postgres/schema.sql",
      "postgres/data.sql",
      "media/index.json",
      "checkpoint.sqlite",
      "export-audit.jsonl",
      "manifest.json",
      "raw/location_meta.jsonl",
      "raw/contacts.jsonl",
      "raw/notes.jsonl",
      "raw/tasks.jsonl",
      "raw/pipelines.jsonl",
      "raw/opportunities.jsonl",
      "raw/conversations.jsonl",
      "raw/messages.jsonl",
      "raw/calendars.jsonl",
      "raw/appointments.jsonl",
      "raw/workflows.jsonl",
      "raw/forms.jsonl",
      "raw/form_submissions.jsonl",
      "raw/invoices.jsonl",
      "raw/media_files.jsonl",
    ];
    for (const rel of expectedArtifacts) {
      assert.equal(existsSync(join(tmpOut, rel)), true, `Expected output file ${rel}`);
    }

    const mediaIndex = JSON.parse(readFileSync(join(tmpOut, "media", "index.json"), "utf8"));
    const attUrl = `${baseUrl}/media/attachment.png`;
    const brochureUrl = `${baseUrl}/media/brochure.png`;
    assert.ok(mediaIndex[attUrl], "attachment URL must exist in media/index.json");
    assert.ok(mediaIndex[brochureUrl], "brochure URL must exist in media/index.json");
    const expectedAttSha = createHash("sha256").update(PNG_ATTACHMENT).digest("hex");
    assert.equal(mediaIndex[attUrl].sha256, expectedAttSha);
    assert.deepEqual(readFileSync(join(tmpOut, mediaIndex[attUrl].localPath)), PNG_ATTACHMENT);

    const pgSchema = readFileSync(join(tmpOut, "postgres", "schema.sql"), "utf8");
    assert.doesNotMatch(pgSchema, /\bPRAGMA\b|\bFTS5\b|\bVIRTUAL\s+TABLE\b/i);
    const auditRaw = readFileSync(join(tmpOut, "export-audit.jsonl"), "utf8");
    assert.equal(auditRaw.includes(PIT), false, "Audit log must never contain raw PIT token");
    const pgData = readFileSync(join(tmpOut, "postgres", "data.sql"), "utf8");
    assert.match(pgData, /-- Generated by ghl-export/);
    assert.match(pgData, /^BEGIN;/m);
    assert.match(pgData, /INSERT INTO "contacts"/);
    assert.match(pgData, /^COMMIT;/m);

    const dbCtx = createExportDb({ dbPath: join(tmpOut, "export.sqlite") });
    try {
      assert.deepEqual(dbCtx.sql.fkCheck(), []);

      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM contacts").get().n, 2);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM contact_notes").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM contact_tasks").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM pipelines").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM pipeline_stages").get().n, 2);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM opportunities").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM conversations").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM messages").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM calendars").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM appointments").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM workflows").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM forms").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM form_submissions").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM invoices").get().n, 1);
      assert.equal(dbCtx.db.prepare("SELECT COUNT(*) AS n FROM media_files").get().n, 1);

      const wfRow = dbCtx.db.prepare("SELECT nodes_json, edges_json FROM workflows WHERE id = 'wf_1'").get();
      const wfNodes = JSON.parse(wfRow.nodes_json);
      const wfEdges = JSON.parse(wfRow.edges_json);
      assert.equal(wfNodes.length, 3);
      assert.equal(wfEdges.length, 2);

      const medPayload = JSON.parse(dbCtx.db.prepare("SELECT payload_json FROM media_files WHERE id = 'med_1'").get().payload_json);
      assert.equal(medPayload.localPath, mediaIndex[brochureUrl].localPath);
      const msgPayload = JSON.parse(dbCtx.db.prepare("SELECT payload_json FROM messages WHERE id = 'msg_1'").get().payload_json);
      assert.deepEqual(msgPayload.localAttachments, [mediaIndex[attUrl].localPath]);

      const kpis = dbCtx.sql.getLocationKpis(LOCATION_ID);
      assert.ok(kpis);
      assert.equal(Number(kpis.total_contacts), 2);
      assert.equal(Number(kpis.total_opportunities), 1);

      const ftsCount = dbCtx.db.prepare("SELECT COUNT(*) AS n FROM contacts_fts").get().n;
      assert.equal(Number(ftsCount), 2);
      const ftsMatches = dbCtx.sql.searchContactsFts(LOCATION_ID, "Maya", 10);
      assert.equal(ftsMatches.length, 1);
      assert.equal(ftsMatches[0].id, "cnt_1");

      const comp = dbCtx.auth.getPrincipal(COMPANY_ID);
      const loc = dbCtx.auth.getPrincipal(LOCATION_ID);
      assert.equal(comp?.kind, "company");
      assert.equal(loc?.kind, "location");
      assert.equal(loc?.parentId, COMPANY_ID);

      assert.equal(dbCtx.store.kvGet("ui_default_location"), LOCATION_ID);
      const uiPit = dbCtx.store.kvGet(`ui_pit:${LOCATION_ID}`);
      assert.match(String(uiPit), /^pit-[0-9a-f-]{36}$/i);
      const cred = dbCtx.auth.find("pit", uiPit);
      assert.equal(cred?.principalId, LOCATION_ID);
    } finally {
      await dbCtx.close();
    }

    const resumeManifest = await runGhlExport({
      baseUrl: mock.url,
      pitToken: PIT,
      locationId: LOCATION_ID,
      companyId: COMPANY_ID,
      outDir: tmpOut,
      concurrency: 6,
      resume: true,
      verify: true,
      quiet: true,
    });
    assert.equal(resumeManifest.audit.mutatingRequests, 0);
    assert.equal(resumeManifest.sql.fkViolations, 0);

    const dbAfterResume = createExportDb({ dbPath: join(tmpOut, "export.sqlite") });
    try {
      assert.deepEqual(dbAfterResume.sql.fkCheck(), []);
      assert.equal(dbAfterResume.db.prepare("SELECT COUNT(*) AS n FROM contacts").get().n, 2);
      assert.equal(dbAfterResume.db.prepare("SELECT COUNT(*) AS n FROM opportunities").get().n, 1);
      assert.equal(dbAfterResume.db.prepare("SELECT COUNT(*) AS n FROM messages").get().n, 1);
      assert.equal(dbAfterResume.db.prepare("SELECT COUNT(*) AS n FROM appointments").get().n, 1);
    } finally {
      await dbAfterResume.close();
    }
  } finally {
    await mock.close();
    rmSync(tmpOut, { recursive: true, force: true });
  }
});

test("static zero-coupling check: bin/ and src/ have no vendor/ or kit/ imports", () => {
  const files = [...walkMjsFiles(join(REPO_ROOT, "bin")), ...walkMjsFiles(join(REPO_ROOT, "src"))];
  assert.ok(files.length >= 16, `expected >= 16 module files, found ${files.length}`);

  const forbiddenImportRe = /(?:from\s+["'][^"']*(?:\/|^)(?:vendor|kit)\/|import\s*\(\s*["'][^"']*(?:\/|^)(?:vendor|kit)\/)/;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.equal(forbiddenImportRe.test(source), false, `Forbidden vendor/ or kit/ import found in ${file}`);
    assert.equal(/\bcreateGhlSim\b/.test(source), false, `Forbidden createGhlSim reference found in ${file}`);
  }
});
