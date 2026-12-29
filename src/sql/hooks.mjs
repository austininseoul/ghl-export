import { createHash } from "node:crypto";
import { base62 } from "../storage.mjs";

const activeGuards = new WeakMap();

function getGuardSet(sim) {
  let set = activeGuards.get(sim);
  if (!set) {
    set = new Set();
    activeGuards.set(sim, set);
  }
  return set;
}

function stableId(prefix, key) {
  return `${prefix}_${createHash("sha1").update(String(key)).digest("hex").slice(0, 12)}`;
}

function nowIso() {
  return new Date().toISOString();
}

function normEmail(v) {
  return String(v ?? "").trim().toLowerCase();
}

function normPhone(v) {
  return String(v ?? "").replace(/[^\d+]/g, "");
}

function parseJson(raw, fallback) {
  if (raw && typeof raw === "object") return raw;
  try {
    return JSON.parse(raw || "null") ?? fallback;
  } catch {
    return fallback;
  }
}

function workflowMatchesFormSubmitted(wfRow) {
  const triggers = parseJson(wfRow.triggers_json, []);
  if (Array.isArray(triggers) && triggers.some((t) => {
    const type = String(t?.type || t?.triggerType || t?.name || "").toLowerCase();
    return type === "form_submitted" || type === "form submitted";
  })) {
    return true;
  }
  const nodes = parseJson(wfRow.nodes_json, []);
  if (Array.isArray(nodes) && nodes.some((n) => {
    const tType = String(n?.config?.triggerType || "").toLowerCase();
    return n?.type === "trigger" && tType === "form_submitted";
  })) {
    return true;
  }
  return false;
}

function handleFormSubmissionInsert(sim, doc) {
  const db = sim.store.db;
  const locationId = String(doc.locationId ?? doc.location_id ?? "loc_mock_1");
  let contactId = doc.contactId ?? doc.contact_id ?? null;

  if (!contactId) {
    const email = normEmail(doc.email ?? doc.others?.email);
    const phone = normPhone(doc.phone ?? doc.others?.phone);

    if (email || phone) {
      let existing = null;
      if (email) {
        existing = db
          .prepare("SELECT id FROM contacts WHERE location_id = ? AND LOWER(email) = ? LIMIT 1")
          .get(locationId, email);
      }
      if (!existing && phone) {
        existing = db
          .prepare("SELECT id FROM contacts WHERE location_id = ? AND REPLACE(REPLACE(REPLACE(REPLACE(phone, ' ', ''), '-', ''), '(', ''), ')', '') = ? LIMIT 1")
          .get(locationId, phone);
      }

      if (existing) {
        contactId = existing.id;
      } else {
        const rawName = String(doc.name ?? doc.fullName ?? doc.others?.name ?? "").trim();
        const firstName = String(doc.firstName ?? doc.others?.firstName ?? rawName.split(/\s+/)[0] ?? "").trim();
        const lastName = String(doc.lastName ?? doc.others?.lastName ?? rawName.split(/\s+/).slice(1).join(" ") ?? "").trim();
        const fullName = rawName || [firstName, lastName].filter(Boolean).join(" ").trim() || email || phone;
        const ts = nowIso();
        const newId = `cnt_fs_${base62(10)}`;
        const created = sim.store.collection("contacts").put({
          id: newId,
          locationId,
          firstName,
          lastName,
          name: fullName,
          contactName: fullName,
          email: doc.email ?? doc.others?.email ?? "",
          phone: doc.phone ?? doc.others?.phone ?? "",
          source: "Form Submission",
          tags: ["form-submission"],
          dateAdded: ts,
          dateUpdated: ts,
        });
        contactId = created.id;
      }

      db.prepare("UPDATE form_submissions SET contact_id = ?, updated_at = ? WHERE id = ?")
        .run(contactId, nowIso(), String(doc.id));

      const fsCol = sim.store.collection("form_submissions");
      const curFs = fsCol.get(doc.id);
      if (curFs && curFs.contactId !== contactId) {
        fsCol.patch(doc.id, { contactId, updatedAt: nowIso() });
      }
    }
  }

  if (!contactId) return;

  const publishedWfs = db
    .prepare("SELECT id, name, triggers_json, nodes_json FROM workflows WHERE location_id = ? AND status = 'published'")
    .all(locationId);

  const matchingWfs = publishedWfs.filter(workflowMatchesFormSubmitted);
  const enrollCol = sim.store.collection("workflow_enrollments");
  const logCol = sim.store.collection("workflow_execution_logs");
  const ts = nowIso();

  for (const wf of matchingWfs) {
    const enrollId = stableId("wfe", `${wf.id}:${doc.id}`);
    const exists = db.prepare("SELECT 1 FROM workflow_enrollments WHERE id = ?").get(enrollId);
    if (exists) continue;

    enrollCol.put({
      id: enrollId,
      locationId,
      workflowId: wf.id,
      contactId,
      status: "active",
      currentNodeId: "n_trigger",
      enrolledAt: ts,
      submissionId: doc.id,
      triggerType: "form_submitted",
      createdAt: ts,
      updatedAt: ts,
    });

    const logId = stableId("wfl", `${enrollId}:trigger`);
    logCol.put({
      id: logId,
      locationId,
      workflowId: wf.id,
      enrollmentId: enrollId,
      contactId,
      nodeId: "n_trigger",
      actionType: "form_submitted",
      status: "executed",
      message: `Enrolled via form submission ${doc.id}`,
      durationMs: 0,
      executedAt: ts,
      createdAt: ts,
      updatedAt: ts,
    });
  }
}

function handleMessageInsert(sim, doc) {
  const db = sim.store.db;
  const conversationId = doc.conversationId ?? doc.conversation_id;
  if (!conversationId) return;

  const direction = String(doc.direction || "outbound").toLowerCase();
  const isInbound = direction === "inbound";
  const body = String(doc.body ?? doc.message ?? doc.html ?? "");
  const messageType = String(doc.messageType ?? doc.message_type ?? "TYPE_SMS");
  const rawDate = doc.dateAdded ?? doc.createdAt ?? doc.created_at ?? nowIso();
  const messageDate = typeof rawDate === "number" ? new Date(rawDate).toISOString() : String(rawDate);
  const ts = nowIso();

  const existing = db
    .prepare("SELECT id, unread_count FROM conversations WHERE id = ?")
    .get(String(conversationId));
  if (!existing) return;

  const nextUnread = isInbound ? Number(existing.unread_count || 0) + 1 : Number(existing.unread_count || 0);

  db.prepare(`
    UPDATE conversations
    SET last_message_body = ?,
        last_message_type = ?,
        last_message_direction = ?,
        last_message_date = ?,
        unread_count = ?,
        updated_at = ?
    WHERE id = ?
  `).run(body, messageType, isInbound ? "inbound" : "outbound", messageDate, nextUnread, ts, String(conversationId));

  const convCol = sim.store.collection("conversations");
  const curConv = convCol.get(conversationId);
  if (curConv) {
    convCol.patch(conversationId, {
      lastMessageBody: body,
      lastMessageType: messageType,
      lastMessageDirection: isInbound ? "inbound" : "outbound",
      lastMessageDate: Date.parse(messageDate) || Date.now(),
      unreadCount: nextUnread,
      dateUpdated: ts,
    });
  }
}

function handlePaymentTransactionInsert(sim, doc) {
  const invoiceId = doc.invoiceId ?? doc.invoice_id;
  const status = String(doc.status || "").toLowerCase();
  if (!invoiceId || status !== "succeeded") return;

  const db = sim.store.db;
  const inv = db.prepare("SELECT id, total, status FROM invoices WHERE id = ?").get(String(invoiceId));
  if (!inv) return;

  const ts = nowIso();
  const paidAmount = Number(inv.total ?? doc.amount ?? 0);

  db.prepare(`
    UPDATE invoices
    SET status = 'paid',
        amount_due = 0,
        amount_paid = ?,
        paid_at = ?,
        updated_at = ?
    WHERE id = ?
  `).run(paidAmount, ts, ts, String(invoiceId));

  const invCol = sim.store.collection("invoices");
  const curInv = invCol.get(invoiceId);
  if (curInv) {
    invCol.patch(invoiceId, {
      status: "paid",
      amountDue: 0,
      amountPaid: paidAmount,
      paidAt: ts,
      updatedAt: ts,
    });
  }
}

function handleSnapshotDeploymentInsert(sim, doc) {
  const db = sim.store.db;
  const snapshotId = doc.snapshotId ?? doc.snapshot_id;
  const targetLocationId = doc.targetLocationId ?? doc.target_location_id ?? doc.locationId ?? doc.location_id;
  if (!snapshotId || !targetLocationId) return;

  const snapDoc = sim.store.collection("snapshots").get(snapshotId);
  const snapRow = db.prepare("SELECT * FROM snapshots WHERE id = ?").get(String(snapshotId));
  if (!snapDoc && !snapRow) return;

  const snapPayload = snapDoc || parseJson(snapRow?.payload_json, {});
  const sourceLocationId = snapPayload.sourceLocationId ?? snapPayload.source_location_id ?? snapRow?.source_location_id ?? null;
  const assets = snapPayload.assets || {};
  const ts = nowIso();

  const pipeCol = sim.store.collection("pipelines");
  const wfCol = sim.store.collection("workflows");
  const formCol = sim.store.collection("forms");
  const cfCol = sim.store.collection("custom_fields");

  const cloned = { pipelines: 0, workflows: 0, forms: 0, customFields: 0 };

  // Helper to check if a resource with the same name already exists in target location
  const hasRowByName = (table, name) =>
    Boolean(db.prepare(`SELECT 1 FROM ${table} WHERE location_id = ? AND LOWER(name) = LOWER(?) LIMIT 1`).get(String(targetLocationId), String(name)));

  // 1. Pipelines from snapshot.assets or sourceLocationId
  const assetPipelines = Array.isArray(assets.pipelines) ? assets.pipelines : [];
  for (const p of assetPipelines) {
    const name = String(p?.name || "Snapshot Pipeline");
    if (hasRowByName("pipelines", name)) continue;
    const newPipeId = stableId("pipe_snap", `${snapshotId}:${targetLocationId}:${name}`);
    const stages = Array.isArray(p.stages)
      ? p.stages.map((st, idx) =>
          typeof st === "string"
            ? { id: stableId("stg_snap", `${newPipeId}:${idx}:${st}`), name: st, position: idx }
            : { id: stableId("stg_snap", `${newPipeId}:${idx}:${st.name}`), name: st.name || `Stage ${idx + 1}`, position: st.position ?? idx },
        )
      : [];
    pipeCol.put({ id: newPipeId, locationId: targetLocationId, name, stages, dateAdded: ts, dateUpdated: ts });
    cloned.pipelines += 1;
  }

  // 2. Workflows from snapshot.assets
  const assetWorkflows = Array.isArray(assets.workflows) ? assets.workflows : [];
  for (const w of assetWorkflows) {
    const name = String(w?.name || "Snapshot Workflow");
    if (hasRowByName("workflows", name)) continue;
    const newWfId = stableId("wf_snap", `${snapshotId}:${targetLocationId}:${name}`);
    wfCol.put({
      id: newWfId,
      locationId: targetLocationId,
      name,
      status: w.status || "draft",
      version: Number(w.version || 1),
      triggers: Array.isArray(w.triggers) ? w.triggers : [],
      nodes: Array.isArray(w.nodes) ? w.nodes : [],
      edges: Array.isArray(w.edges) ? w.edges : [],
      createdAt: ts,
      updatedAt: ts,
    });
    cloned.workflows += 1;
  }

  // 3. Forms from snapshot.assets
  const assetForms = Array.isArray(assets.forms) ? assets.forms : [];
  for (const f of assetForms) {
    const name = String(f?.name || "Snapshot Form");
    if (hasRowByName("forms", name)) continue;
    const newFormId = stableId("form_snap", `${snapshotId}:${targetLocationId}:${name}`);
    formCol.put({
      id: newFormId,
      locationId: targetLocationId,
      name,
      submitButtonText: f.submitButtonText || "Submit",
      fields: Array.isArray(f.fields) ? f.fields : [],
      createdAt: ts,
      updatedAt: ts,
    });
    cloned.forms += 1;
  }

  // 4. Custom fields from snapshot.assets
  const assetFields = Array.isArray(assets.customFields ?? assets.custom_fields)
    ? (assets.customFields ?? assets.custom_fields)
    : [];
  for (const cf of assetFields) {
    const fieldKey = String(cf?.fieldKey ?? cf?.field_key ?? cf?.key ?? cf?.name ?? "").trim();
    if (!fieldKey) continue;
    const model = String(cf?.model || "contact");
    const exists = db
      .prepare("SELECT 1 FROM custom_fields WHERE location_id = ? AND model = ? AND field_key = ? LIMIT 1")
      .get(String(targetLocationId), model, fieldKey);
    if (exists) continue;
    const newCfId = stableId("cf_snap", `${snapshotId}:${targetLocationId}:${model}:${fieldKey}`);
    cfCol.put({
      id: newCfId,
      locationId: targetLocationId,
      name: cf.name || fieldKey,
      fieldKey,
      model,
      dataType: cf.dataType || cf.data_type || "TEXT",
      placeholder: cf.placeholder || "",
      position: Number(cf.position || 0),
      picklistOptions: Array.isArray(cf.picklistOptions) ? cf.picklistOptions : [],
      createdAt: ts,
      updatedAt: ts,
    });
    cloned.customFields += 1;
  }

  // 5. Clone from sourceLocationId if specified on the snapshot
  if (sourceLocationId && String(sourceLocationId) !== String(targetLocationId)) {
    const srcPipes = db.prepare("SELECT * FROM pipelines WHERE location_id = ?").all(String(sourceLocationId));
    for (const sp of srcPipes) {
      if (hasRowByName("pipelines", sp.name)) continue;
      const newPipeId = stableId("pipe_snap", `${snapshotId}:${targetLocationId}:${sp.id}`);
      const srcStages = db
        .prepare("SELECT * FROM pipeline_stages WHERE pipeline_id = ? ORDER BY position ASC")
        .all(sp.id);
      const stages = srcStages.map((st, idx) => ({
        id: stableId("stg_snap", `${newPipeId}:${st.id}`),
        name: st.name,
        position: st.position ?? idx,
      }));
      pipeCol.put({ id: newPipeId, locationId: targetLocationId, name: sp.name, stages, dateAdded: ts, dateUpdated: ts });
      cloned.pipelines += 1;
    }

    const srcWfs = db.prepare("SELECT * FROM workflows WHERE location_id = ?").all(String(sourceLocationId));
    for (const sw of srcWfs) {
      if (hasRowByName("workflows", sw.name)) continue;
      const newWfId = stableId("wf_snap", `${snapshotId}:${targetLocationId}:${sw.id}`);
      wfCol.put({
        id: newWfId,
        locationId: targetLocationId,
        name: sw.name,
        description: sw.description || "",
        status: sw.status || "draft",
        version: Number(sw.version || 1),
        triggers: parseJson(sw.triggers_json, []),
        nodes: parseJson(sw.nodes_json, []),
        edges: parseJson(sw.edges_json, []),
        settings: parseJson(sw.settings_json, {}),
        createdAt: ts,
        updatedAt: ts,
      });
      cloned.workflows += 1;
    }

    const srcForms = db.prepare("SELECT * FROM forms WHERE location_id = ?").all(String(sourceLocationId));
    for (const sf of srcForms) {
      if (hasRowByName("forms", sf.name)) continue;
      const newFormId = stableId("form_snap", `${snapshotId}:${targetLocationId}:${sf.id}`);
      formCol.put({
        id: newFormId,
        locationId: targetLocationId,
        name: sf.name,
        submitButtonText: sf.submit_button_text || "Submit",
        fields: parseJson(sf.fields_json, []),
        settings: parseJson(sf.settings_json, {}),
        createdAt: ts,
        updatedAt: ts,
      });
      cloned.forms += 1;
    }

    const srcFields = db.prepare("SELECT * FROM custom_fields WHERE location_id = ?").all(String(sourceLocationId));
    for (const scf of srcFields) {
      const exists = db
        .prepare("SELECT 1 FROM custom_fields WHERE location_id = ? AND model = ? AND field_key = ? LIMIT 1")
        .get(String(targetLocationId), scf.model, scf.field_key);
      if (exists) continue;
      const newCfId = stableId("cf_snap", `${snapshotId}:${targetLocationId}:${scf.id}`);
      cfCol.put({
        id: newCfId,
        locationId: targetLocationId,
        name: scf.name,
        fieldKey: scf.field_key,
        model: scf.model,
        dataType: scf.data_type,
        placeholder: scf.placeholder || "",
        position: Number(scf.position || 0),
        isRequired: scf.is_required === 1,
        picklistOptions: parseJson(scf.picklist_options_json, []),
        createdAt: ts,
        updatedAt: ts,
      });
      cloned.customFields += 1;
    }
  }

  // Persist deployment summary without re-entering
  db.prepare("UPDATE snapshot_deployments SET summary_json = ?, updated_at = ? WHERE id = ?")
    .run(JSON.stringify(cloned), ts, String(doc.id));
}

export function runRelationalSideEffects(sim, collectionName, op, doc) {
  if (!doc || !doc.id) return;
  if (op !== "insert") return;

  const guardKey = `${collectionName}:${doc.id}`;
  const guard = getGuardSet(sim);
  if (guard.has(guardKey)) return;

  guard.add(guardKey);
  try {
    switch (collectionName) {
      case "form_submissions":
        handleFormSubmissionInsert(sim, doc);
        break;
      case "messages":
        handleMessageInsert(sim, doc);
        break;
      case "payment_transactions":
        handlePaymentTransactionInsert(sim, doc);
        break;
      case "snapshot_deployments":
        handleSnapshotDeploymentInsert(sim, doc);
        break;
      default:
        break;
    }
  } finally {
    guard.delete(guardKey);
  }
}
