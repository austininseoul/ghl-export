import { createHash } from "node:crypto";
import { runRelationalSideEffects } from "./hooks.mjs";

const DEFAULT_COMPANY_ID = "cmp_cook_demo";
const DEFAULT_LOCATION_ID = "loc_mock_1";

// Delete order helper keeps PRAGMA foreign_keys = ON during reset().
const SELF_REF_NULLABLES = [
  ["workflow_folders", "parent_folder_id"],
  ["email_templates", "parent_folder_id"],
  ["media_files", "folder_id"],
];

function nowIso() {
  return new Date().toISOString();
}

function toIso(value, fallback = nowIso()) {
  if (value === null || value === undefined || value === "") return fallback;
  if (typeof value === "number" && Number.isFinite(value)) return new Date(value).toISOString();
  const s = String(value);
  return s || fallback;
}

function toIntBool(value, fallback = 0) {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value ? 1 : 0;
  const s = String(value).toLowerCase();
  if (["true", "1", "yes"].includes(s)) return 1;
  if (["false", "0", "no"].includes(s)) return 0;
  return fallback;
}

function toNum(value, fallback = 0) {
  if (value === undefined || value === null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toInt(value, fallback = 0) {
  return Math.trunc(toNum(value, fallback));
}

function toJson(value, fallback = "{}") {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "string") {
    try {
      JSON.parse(value);
      return value;
    } catch {
      return fallback;
    }
  }
  try {
    return JSON.stringify(value);
  } catch {
    return fallback;
  }
}

function str(value, fallback = "") {
  if (value === undefined || value === null) return fallback;
  return String(value);
}

function optStr(value) {
  if (value === undefined || value === null || value === "") return null;
  return String(value);
}

function enumVal(value, allowed, fallback, aliases = {}, upper = false) {
  if (value === undefined || value === null || value === "") return fallback;
  const raw = String(value).trim();
  const normalized = upper ? raw.toUpperCase() : raw.toLowerCase();
  if (aliases[normalized]) return aliases[normalized];
  if (allowed.includes(normalized)) return normalized;
  if (aliases[raw.toLowerCase()]) return aliases[raw.toLowerCase()];
  const match = allowed.find((a) => a.toLowerCase() === raw.toLowerCase());
  return match ?? fallback;
}

function hashId(prefix, key) {
  return `${prefix}_${createHash("sha1").update(String(key)).digest("hex").slice(0, 12)}`;
}

function slugify(value, fallback = "item") {
  const s = String(value ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  return s || fallback;
}

function quoteIdent(name) {
  return `"${String(name).replace(/"/g, '""')}"`;
}

// ---------------------------------------------------------------------------
// FK Parent Auto-Ensurers
// ---------------------------------------------------------------------------
function createEnsurers(db) {
  const stmts = {
    company: db.prepare("INSERT OR IGNORE INTO companies (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)"),
    location: db.prepare("INSERT OR IGNORE INTO locations (id, company_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    user: db.prepare("INSERT OR IGNORE INTO users (id, company_id, location_id, name, email, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    business: db.prepare("INSERT OR IGNORE INTO businesses (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    contact: db.prepare("INSERT OR IGNORE INTO contacts (id, location_id, full_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    tagById: db.prepare("SELECT id FROM tags WHERE id = ?"),
    tagByLocName: db.prepare("SELECT id FROM tags WHERE location_id = ? AND name = ?"),
    tagIns: db.prepare("INSERT OR IGNORE INTO tags (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    customFieldById: db.prepare("SELECT id FROM custom_fields WHERE id = ?"),
    customFieldByKey: db.prepare("SELECT id FROM custom_fields WHERE location_id = ? AND model = ? AND field_key = ?"),
    customFieldIns: db.prepare("INSERT OR IGNORE INTO custom_fields (id, location_id, name, field_key, model, data_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'TEXT', ?, ?)"),
    customObject: db.prepare("INSERT OR IGNORE INTO custom_objects (id, location_id, object_key, singular_label, plural_label, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"),
    association: db.prepare("INSERT OR IGNORE INTO associations (id, location_id, association_key, first_object_key, second_object_key, created_at, updated_at) VALUES (?, ?, ?, 'contact', 'custom_object', ?, ?)"),
    pipeline: db.prepare("INSERT OR IGNORE INTO pipelines (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    pipelineStage: db.prepare("INSERT OR IGNORE INTO pipeline_stages (id, location_id, pipeline_id, name, position, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)"),
    lostReason: db.prepare("INSERT OR IGNORE INTO opportunity_lost_reasons (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    opportunity: db.prepare("INSERT OR IGNORE INTO opportunities (id, location_id, pipeline_id, pipeline_stage_id, contact_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
    conversation: db.prepare("INSERT OR IGNORE INTO conversations (id, location_id, contact_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    message: db.prepare("INSERT OR IGNORE INTO messages (id, location_id, conversation_id, contact_id, direction, created_at, updated_at) VALUES (?, ?, ?, ?, 'outbound', ?, ?)"),
    phonePool: db.prepare("INSERT OR IGNORE INTO phone_number_pools (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    calendarGroup: db.prepare("INSERT OR IGNORE INTO calendar_groups (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    calendar: db.prepare("INSERT OR IGNORE INTO calendars (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    calService: db.prepare("INSERT OR IGNORE INTO calendar_services (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    calResource: db.prepare("INSERT OR IGNORE INTO calendar_resources (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    appointment: db.prepare("INSERT OR IGNORE INTO appointments (id, location_id, calendar_id, contact_id, start_time, end_time, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"),
    meetingRoom: db.prepare("INSERT OR IGNORE INTO meeting_rooms (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    workflowFolder: db.prepare("INSERT OR IGNORE INTO workflow_folders (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    workflow: db.prepare("INSERT OR IGNORE INTO workflows (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    workflowEnrollment: db.prepare("INSERT OR IGNORE INTO workflow_enrollments (id, location_id, workflow_id, contact_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"),
    productCollection: db.prepare("INSERT OR IGNORE INTO product_collections (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    product: db.prepare("INSERT OR IGNORE INTO products (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    productPrice: db.prepare("INSERT OR IGNORE INTO product_prices (id, location_id, product_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"),
    invoiceById: db.prepare("SELECT id FROM invoices WHERE id = ?"),
    invoiceIns: db.prepare("INSERT OR IGNORE INTO invoices (id, location_id, invoice_number, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"),
    coupon: db.prepare("INSERT OR IGNORE INTO payment_coupons (id, location_id, name, code, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"),
    paymentLink: db.prepare("INSERT OR IGNORE INTO payment_links (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    paymentOrder: db.prepare("INSERT OR IGNORE INTO payment_orders (id, location_id, created_at, updated_at) VALUES (?, ?, ?, ?)"),
    paymentSub: db.prepare("INSERT OR IGNORE INTO payment_subscriptions (id, location_id, created_at, updated_at) VALUES (?, ?, ?, ?)"),
    domain: db.prepare("INSERT OR IGNORE INTO domains (id, location_id, domain, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    funnel: db.prepare("INSERT OR IGNORE INTO funnels (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    form: db.prepare("INSERT OR IGNORE INTO forms (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    survey: db.prepare("INSERT OR IGNORE INTO surveys (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    blog: db.prepare("INSERT OR IGNORE INTO blogs (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    emailTemplate: db.prepare("INSERT OR IGNORE INTO email_templates (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    knowledgeBase: db.prepare("INSERT OR IGNORE INTO knowledge_bases (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    aiAgent: db.prepare("INSERT OR IGNORE INTO ai_agents (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    certTemplate: db.prepare("INSERT OR IGNORE INTO certificate_templates (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    course: db.prepare("INSERT OR IGNORE INTO courses (id, location_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    courseOffer: db.prepare("INSERT OR IGNORE INTO course_offers (id, location_id, course_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"),
    communityGroup: db.prepare("INSERT OR IGNORE INTO community_groups (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    review: db.prepare("INSERT OR IGNORE INTO reviews (id, location_id, rating, created_at, updated_at) VALUES (?, ?, 5, ?, ?)"),
    mediaFile: db.prepare("INSERT OR IGNORE INTO media_files (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    marketplaceApp: db.prepare("INSERT OR IGNORE INTO marketplace_apps (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)"),
    webhook: db.prepare("INSERT OR IGNORE INTO webhooks (id, target_url, created_at, updated_at) VALUES (?, 'https://example.test/webhook', ?, ?)"),
    snapshot: db.prepare("INSERT OR IGNORE INTO snapshots (id, company_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
    dashboard: db.prepare("INSERT OR IGNORE INTO reporting_dashboards (id, location_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"),
  };

  function ensureCompany(id, name) {
    const cid = optStr(id) ?? DEFAULT_COMPANY_ID;
    const ts = nowIso();
    stmts.company.run(cid, str(name, cid), ts, ts);
    return cid;
  }

  function ensureLocation(id, companyId, name) {
    const lid = optStr(id) ?? DEFAULT_LOCATION_ID;
    const cid = ensureCompany(companyId);
    const ts = nowIso();
    stmts.location.run(lid, cid, str(name, lid), ts, ts);
    return lid;
  }

  function ensureUser(id, locationId, companyId) {
    const uid = optStr(id);
    if (!uid) return null;
    const lid = locationId ? ensureLocation(locationId, companyId) : null;
    const cid = companyId ? ensureCompany(companyId) : null;
    const ts = nowIso();
    stmts.user.run(uid, cid, lid, uid, `${uid}@local.test`, ts, ts);
    return uid;
  }

  function ensureBusiness(id, locationId) {
    const bid = optStr(id);
    if (!bid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.business.run(bid, lid, bid, ts, ts);
    return bid;
  }

  function ensureContact(id, locationId) {
    const cid = optStr(id);
    if (!cid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.contact.run(cid, lid, cid, ts, ts);
    return cid;
  }

  function ensureTag(locationId, name, explicitId) {
    const lid = ensureLocation(locationId);
    const tagName = str(name).trim();
    if (!tagName) return null;
    const byName = stmts.tagByLocName.get(lid, tagName);
    if (byName) return byName.id;
    const tid = optStr(explicitId) ?? hashId("tag", `${lid}:${tagName}`);
    const byId = stmts.tagById.get(tid);
    if (byId) return byId.id;
    const ts = nowIso();
    stmts.tagIns.run(tid, lid, tagName, ts, ts);
    return stmts.tagByLocName.get(lid, tagName)?.id ?? tid;
  }

  function ensureCustomField(id, locationId, name, model = "contact", fieldKey) {
    const lid = ensureLocation(locationId);
    const fid = optStr(id);
    if (fid) {
      const byId = stmts.customFieldById.get(fid);
      if (byId) return byId.id;
    }
    const fKey = str(fieldKey || fid || name || "field");
    const byKey = stmts.customFieldByKey.get(lid, model, fKey);
    if (byKey) return byKey.id;
    const finalId = fid ?? hashId("cf", `${lid}:${model}:${fKey}`);
    const ts = nowIso();
    stmts.customFieldIns.run(finalId, lid, str(name, fKey), fKey, model, ts, ts);
    return stmts.customFieldById.get(finalId)?.id ?? stmts.customFieldByKey.get(lid, model, fKey)?.id ?? finalId;
  }

  function ensureCustomObject(id, locationId) {
    const oid = optStr(id);
    if (!oid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.customObject.run(oid, lid, `custom_objects.${slugify(oid)}`, oid, `${oid}s`, ts, ts);
    return oid;
  }

  function ensureAssociation(id, locationId) {
    const aid = optStr(id);
    if (!aid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.association.run(aid, lid, `assoc_${slugify(aid)}`, ts, ts);
    return aid;
  }

  function ensurePipeline(id, locationId) {
    const pid = optStr(id);
    if (!pid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.pipeline.run(pid, lid, pid, ts, ts);
    return pid;
  }

  function ensurePipelineStage(id, pipelineId, locationId) {
    const sid = optStr(id);
    if (!sid) return null;
    const lid = ensureLocation(locationId);
    const pid = ensurePipeline(pipelineId ?? `pipe_${lid}_default`, lid);
    const ts = nowIso();
    stmts.pipelineStage.run(sid, lid, pid, sid, ts, ts);
    return sid;
  }

  function ensureLostReason(id, locationId) {
    const rid = optStr(id);
    if (!rid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.lostReason.run(rid, lid, rid, ts, ts);
    return rid;
  }

  function ensureOpportunity(id, locationId) {
    const oid = optStr(id);
    if (!oid) return null;
    const lid = ensureLocation(locationId);
    const pid = ensurePipeline(`pipe_${lid}_default`, lid);
    const sid = ensurePipelineStage(`stg_${lid}_default`, pid, lid);
    const cid = ensureContact(`cnt_${lid}_default`, lid);
    const ts = nowIso();
    stmts.opportunity.run(oid, lid, pid, sid, cid, oid, ts, ts);
    return oid;
  }

  function ensureConversation(id, locationId, contactId) {
    const cvid = optStr(id);
    if (!cvid) return null;
    const lid = ensureLocation(locationId);
    const cid = ensureContact(contactId ?? `cnt_${lid}_default`, lid);
    const ts = nowIso();
    stmts.conversation.run(cvid, lid, cid, ts, ts);
    return cvid;
  }

  function ensureMessage(id, locationId, conversationId, contactId) {
    const mid = optStr(id);
    if (!mid) return null;
    const lid = ensureLocation(locationId);
    const cid = ensureContact(contactId ?? `cnt_${lid}_default`, lid);
    const cvid = ensureConversation(conversationId ?? `conv_${lid}_default`, lid, cid);
    const ts = nowIso();
    stmts.message.run(mid, lid, cvid, cid, ts, ts);
    return mid;
  }

  function ensurePhonePool(id, locationId) {
    const pid = optStr(id);
    if (!pid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.phonePool.run(pid, lid, pid, ts, ts);
    return pid;
  }

  function ensureCalendarGroup(id, locationId) {
    const gid = optStr(id);
    if (!gid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.calendarGroup.run(gid, lid, gid, ts, ts);
    return gid;
  }

  function ensureCalendar(id, locationId) {
    const cid = optStr(id);
    if (!cid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.calendar.run(cid, lid, cid, ts, ts);
    return cid;
  }

  function ensureCalendarService(id, locationId) {
    const sid = optStr(id);
    if (!sid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.calService.run(sid, lid, sid, ts, ts);
    return sid;
  }

  function ensureCalendarResource(id, locationId) {
    const rid = optStr(id);
    if (!rid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.calResource.run(rid, lid, rid, ts, ts);
    return rid;
  }

  function ensureAppointment(id, locationId) {
    const aid = optStr(id);
    if (!aid) return null;
    const lid = ensureLocation(locationId);
    const calId = ensureCalendar(`cal_${lid}_default`, lid);
    const cntId = ensureContact(`cnt_${lid}_default`, lid);
    const ts = nowIso();
    stmts.appointment.run(aid, lid, calId, cntId, ts, ts, ts, ts);
    return aid;
  }

  function ensureMeetingRoom(id, locationId) {
    const rid = optStr(id);
    if (!rid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.meetingRoom.run(rid, lid, rid, ts, ts);
    return rid;
  }

  function ensureWorkflowFolder(id, locationId) {
    const fid = optStr(id);
    if (!fid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.workflowFolder.run(fid, lid, fid, ts, ts);
    return fid;
  }

  function ensureWorkflow(id, locationId) {
    const wid = optStr(id);
    if (!wid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.workflow.run(wid, lid, wid, ts, ts);
    return wid;
  }

  function ensureWorkflowEnrollment(id, workflowId, contactId, locationId) {
    const eid = optStr(id);
    if (!eid) return null;
    const lid = ensureLocation(locationId);
    const wid = ensureWorkflow(workflowId ?? `wf_${lid}_default`, lid);
    const cid = ensureContact(contactId ?? `cnt_${lid}_default`, lid);
    const ts = nowIso();
    stmts.workflowEnrollment.run(eid, lid, wid, cid, ts, ts);
    return eid;
  }

  function ensureProductCollection(id, locationId) {
    const cid = optStr(id);
    if (!cid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.productCollection.run(cid, lid, cid, ts, ts);
    return cid;
  }

  function ensureProduct(id, locationId) {
    const pid = optStr(id);
    if (!pid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.product.run(pid, lid, pid, ts, ts);
    return pid;
  }

  function ensureProductPrice(id, productId, locationId) {
    const prid = optStr(id);
    if (!prid) return null;
    const lid = ensureLocation(locationId);
    const pid = ensureProduct(productId ?? `prod_${lid}_default`, lid);
    const ts = nowIso();
    stmts.productPrice.run(prid, lid, pid, prid, ts, ts);
    return prid;
  }

  function ensureInvoice(id, locationId) {
    const iid = optStr(id);
    if (!iid) return null;
    if (stmts.invoiceById.get(iid)) return iid;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.invoiceIns.run(iid, lid, iid, iid, ts, ts);
    return iid;
  }

  function ensureCoupon(id, locationId) {
    const cid = optStr(id);
    if (!cid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.coupon.run(cid, lid, cid, cid, ts, ts);
    return cid;
  }

  function ensurePaymentLink(id, locationId) {
    const plid = optStr(id);
    if (!plid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.paymentLink.run(plid, lid, plid, ts, ts);
    return plid;
  }

  function ensurePaymentOrder(id, locationId) {
    const oid = optStr(id);
    if (!oid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.paymentOrder.run(oid, lid, ts, ts);
    return oid;
  }

  function ensurePaymentSub(id, locationId) {
    const sid = optStr(id);
    if (!sid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.paymentSub.run(sid, lid, ts, ts);
    return sid;
  }

  function ensureDomain(id, locationId) {
    const did = optStr(id);
    if (!did) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.domain.run(did, lid, `${slugify(did)}.example.test`, ts, ts);
    return did;
  }

  function ensureFunnel(id, locationId) {
    const fid = optStr(id);
    if (!fid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.funnel.run(fid, lid, fid, ts, ts);
    return fid;
  }

  function ensureForm(id, locationId) {
    const fid = optStr(id);
    if (!fid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.form.run(fid, lid, fid, ts, ts);
    return fid;
  }

  function ensureSurvey(id, locationId) {
    const sid = optStr(id);
    if (!sid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.survey.run(sid, lid, sid, ts, ts);
    return sid;
  }

  function ensureBlog(id, locationId) {
    const bid = optStr(id);
    if (!bid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.blog.run(bid, lid, bid, ts, ts);
    return bid;
  }

  function ensureEmailTemplate(id, locationId) {
    const eid = optStr(id);
    if (!eid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.emailTemplate.run(eid, lid, eid, ts, ts);
    return eid;
  }

  function ensureKnowledgeBase(id, locationId) {
    const kid = optStr(id);
    if (!kid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.knowledgeBase.run(kid, lid, kid, ts, ts);
    return kid;
  }

  function ensureAiAgent(id, locationId) {
    const aid = optStr(id);
    if (!aid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.aiAgent.run(aid, lid, aid, ts, ts);
    return aid;
  }

  function ensureCertTemplate(id, locationId) {
    const tid = optStr(id);
    if (!tid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.certTemplate.run(tid, lid, tid, ts, ts);
    return tid;
  }

  function ensureCourse(id, locationId) {
    const cid = optStr(id);
    if (!cid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.course.run(cid, lid, cid, ts, ts);
    return cid;
  }

  function ensureCourseOffer(id, courseId, locationId) {
    const oid = optStr(id);
    if (!oid) return null;
    const lid = ensureLocation(locationId);
    const cid = ensureCourse(courseId ?? `crs_${lid}_default`, lid);
    const ts = nowIso();
    stmts.courseOffer.run(oid, lid, cid, oid, ts, ts);
    return oid;
  }

  function ensureCommunityGroup(id, locationId) {
    const gid = optStr(id);
    if (!gid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.communityGroup.run(gid, lid, gid, ts, ts);
    return gid;
  }

  function ensureReview(id, locationId) {
    const rid = optStr(id);
    if (!rid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.review.run(rid, lid, ts, ts);
    return rid;
  }

  function ensureMediaFile(id, locationId) {
    const mid = optStr(id);
    if (!mid) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.mediaFile.run(mid, lid, mid, ts, ts);
    return mid;
  }

  function ensureMarketplaceApp(id) {
    const aid = optStr(id);
    if (!aid) return null;
    const ts = nowIso();
    stmts.marketplaceApp.run(aid, aid, ts, ts);
    return aid;
  }

  function ensureWebhook(id) {
    const wid = optStr(id);
    if (!wid) return null;
    const ts = nowIso();
    stmts.webhook.run(wid, ts, ts);
    return wid;
  }

  function ensureSnapshot(id, companyId) {
    const sid = optStr(id);
    if (!sid) return null;
    const cid = ensureCompany(companyId);
    const ts = nowIso();
    stmts.snapshot.run(sid, cid, sid, ts, ts);
    return sid;
  }

  function ensureDashboard(id, locationId) {
    const did = optStr(id);
    if (!did) return null;
    const lid = ensureLocation(locationId);
    const ts = nowIso();
    stmts.dashboard.run(did, lid, did, ts, ts);
    return did;
  }

  return {
    ensureCompany,
    ensureLocation,
    ensureUser,
    ensureBusiness,
    ensureContact,
    ensureTag,
    ensureCustomField,
    ensureCustomObject,
    ensureAssociation,
    ensurePipeline,
    ensurePipelineStage,
    ensureLostReason,
    ensureOpportunity,
    ensureConversation,
    ensureMessage,
    ensurePhonePool,
    ensureCalendarGroup,
    ensureCalendar,
    ensureCalendarService,
    ensureCalendarResource,
    ensureAppointment,
    ensureMeetingRoom,
    ensureWorkflowFolder,
    ensureWorkflow,
    ensureWorkflowEnrollment,
    ensureProductCollection,
    ensureProduct,
    ensureProductPrice,
    ensureInvoice,
    ensureCoupon,
    ensurePaymentLink,
    ensurePaymentOrder,
    ensurePaymentSub,
    ensureDomain,
    ensureFunnel,
    ensureForm,
    ensureSurvey,
    ensureBlog,
    ensureEmailTemplate,
    ensureKnowledgeBase,
    ensureAiAgent,
    ensureCertTemplate,
    ensureCourse,
    ensureCourseOffer,
    ensureCommunityGroup,
    ensureReview,
    ensureMediaFile,
    ensureMarketplaceApp,
    ensureWebhook,
    ensureSnapshot,
    ensureDashboard,
  };
}

// ---------------------------------------------------------------------------
// Generic Upsert Helper
// ---------------------------------------------------------------------------
function makeUpserter(db, table, cols) {
  const colList = cols.join(", ");
  const placeholders = cols.map(() => "?").join(", ");
  const updates = cols
    .filter((c) => c !== "id" && c !== "created_at")
    .map((c) => `${c} = excluded.${c}`)
    .join(", ");
  const stmt = db.prepare(
    `INSERT INTO ${table} (${colList}) VALUES (${placeholders}) ON CONFLICT(id) DO UPDATE SET ${updates}`,
  );
  return (values) => stmt.run(...values);
}

// ---------------------------------------------------------------------------
// Collection Sync Registry
// ---------------------------------------------------------------------------
function createSyncers(db) {
  const e = createEnsurers(db);
  const up = {
    companies: makeUpserter(db, "companies", [
      "id", "name", "slug", "domain", "email", "phone", "timezone", "currency", "plan_tier", "status",
      "logo_url", "website", "address_line1", "city", "state", "country", "postal_code", "settings_json",
      "payload_json", "created_at", "updated_at",
    ]),
    locations: makeUpserter(db, "locations", [
      "id", "company_id", "name", "slug", "domain", "email", "phone", "website", "timezone", "currency",
      "city", "state", "country", "address_line1", "postal_code", "saas_plan_id", "status",
      "allow_duplicate_contact", "settings_json", "payload_json", "created_at", "updated_at",
    ]),
    users: makeUpserter(db, "users", [
      "id", "company_id", "location_id", "first_name", "last_name", "name", "email", "phone", "role",
      "account_type", "status", "avatar_url", "timezone", "permissions_json", "payload_json", "created_at", "updated_at",
    ]),
    location_users: makeUpserter(db, "location_users", [
      "id", "location_id", "user_id", "role", "is_primary", "status", "permissions_json", "payload_json", "created_at", "updated_at",
    ]),
    businesses: makeUpserter(db, "businesses", [
      "id", "location_id", "name", "email", "phone", "website", "address", "city", "state", "postal_code",
      "country", "description", "status", "payload_json", "created_at", "updated_at",
    ]),
    contacts: makeUpserter(db, "contacts", [
      "id", "location_id", "business_id", "first_name", "last_name", "full_name", "company_name", "email",
      "phone", "source", "contact_type", "timezone", "dnd", "dnd_settings_json", "assigned_to", "address1",
      "city", "state", "country", "postal_code", "website", "date_of_birth", "lead_score", "last_activity_at",
      "payload_json", "created_at", "updated_at",
    ]),
    tags: makeUpserter(db, "tags", [
      "id", "location_id", "name", "category", "color", "payload_json", "created_at", "updated_at",
    ]),
    contact_tags: makeUpserter(db, "contact_tags", [
      "id", "location_id", "contact_id", "tag_id", "payload_json", "created_at", "updated_at",
    ]),
    contact_notes: makeUpserter(db, "contact_notes", [
      "id", "location_id", "contact_id", "user_id", "body", "pinned", "payload_json", "created_at", "updated_at",
    ]),
    contact_tasks: makeUpserter(db, "contact_tasks", [
      "id", "location_id", "contact_id", "assigned_to", "title", "body", "due_date", "completed",
      "completed_at", "priority", "payload_json", "created_at", "updated_at",
    ]),
    contact_followers: makeUpserter(db, "contact_followers", [
      "id", "location_id", "contact_id", "user_id", "payload_json", "created_at", "updated_at",
    ]),
    smart_lists: makeUpserter(db, "smart_lists", [
      "id", "location_id", "created_by", "name", "description", "filters_json", "columns_json", "sort_by",
      "sort_direction", "is_shared", "payload_json", "created_at", "updated_at",
    ]),
    custom_fields: makeUpserter(db, "custom_fields", [
      "id", "location_id", "name", "field_key", "model", "data_type", "placeholder", "position", "parent_id",
      "is_required", "picklist_options_json", "payload_json", "created_at", "updated_at",
    ]),
    contact_custom_field_values: makeUpserter(db, "contact_custom_field_values", [
      "id", "location_id", "contact_id", "custom_field_id", "field_value", "value_json", "payload_json", "created_at", "updated_at",
    ]),
    custom_values: makeUpserter(db, "custom_values", [
      "id", "location_id", "name", "field_key", "value", "payload_json", "created_at", "updated_at",
    ]),
    custom_objects: makeUpserter(db, "custom_objects", [
      "id", "location_id", "object_key", "singular_label", "plural_label", "primary_display_property",
      "description", "fields_json", "status", "payload_json", "created_at", "updated_at",
    ]),
    custom_object_records: makeUpserter(db, "custom_object_records", [
      "id", "location_id", "custom_object_id", "owner_id", "display_name", "properties_json", "status",
      "payload_json", "created_at", "updated_at",
    ]),
    associations: makeUpserter(db, "associations", [
      "id", "location_id", "association_key", "first_object_key", "second_object_key", "first_object_label",
      "second_object_label", "association_type", "payload_json", "created_at", "updated_at",
    ]),
    association_relations: makeUpserter(db, "association_relations", [
      "id", "location_id", "association_id", "first_record_id", "second_record_id", "payload_json", "created_at", "updated_at",
    ]),
    scoring_profiles: makeUpserter(db, "scoring_profiles", [
      "id", "location_id", "name", "description", "target_object", "rules_json", "is_active", "payload_json", "created_at", "updated_at",
    ]),
    deleted_contacts: makeUpserter(db, "deleted_contacts", [
      "id", "location_id", "original_contact_id", "deleted_by", "email", "phone", "full_name", "reason",
      "snapshot_json", "deleted_at", "restorable_until", "payload_json", "created_at", "updated_at",
    ]),
    bulk_actions: makeUpserter(db, "bulk_actions", [
      "id", "location_id", "created_by", "action_type", "status", "total_count", "processed_count",
      "failed_count", "started_at", "completed_at", "error_summary", "payload_json", "created_at", "updated_at",
    ]),
    pipelines: makeUpserter(db, "pipelines", [
      "id", "location_id", "name", "description", "show_in_funnel", "show_in_pie_chart", "position",
      "payload_json", "created_at", "updated_at",
    ]),
    pipeline_stages: makeUpserter(db, "pipeline_stages", [
      "id", "location_id", "pipeline_id", "name", "position", "show_in_funnel", "show_in_pie_chart",
      "win_probability", "payload_json", "created_at", "updated_at",
    ]),
    opportunity_lost_reasons: makeUpserter(db, "opportunity_lost_reasons", [
      "id", "location_id", "name", "position", "is_active", "payload_json", "created_at", "updated_at",
    ]),
    opportunities: makeUpserter(db, "opportunities", [
      "id", "location_id", "pipeline_id", "pipeline_stage_id", "contact_id", "assigned_to", "lost_reason_id",
      "name", "status", "monetary_value", "currency", "source", "last_status_change_at", "last_stage_change_at",
      "closed_at", "payload_json", "created_at", "updated_at",
    ]),
    conversations: makeUpserter(db, "conversations", [
      "id", "location_id", "contact_id", "assigned_to", "conversation_type", "status", "starred",
      "unread_count", "last_message_body", "last_message_type", "last_message_direction", "last_message_date",
      "payload_json", "created_at", "updated_at",
    ]),
    messages: makeUpserter(db, "messages", [
      "id", "location_id", "conversation_id", "contact_id", "user_id", "numeric_type", "message_type",
      "direction", "status", "content_type", "subject", "email_from", "email_to", "body", "html_body",
      "call_duration", "call_status", "recording_url", "transcript_json", "attachments_json", "payload_json",
      "created_at", "updated_at",
    ]),
    conv_snippets: makeUpserter(db, "conv_snippets", [
      "id", "location_id", "name", "channel_type", "subject", "body", "folder_name", "attachments_json",
      "payload_json", "created_at", "updated_at",
    ]),
    conv_trigger_links: makeUpserter(db, "conv_trigger_links", [
      "id", "location_id", "name", "redirect_url", "short_code", "click_count", "payload_json", "created_at", "updated_at",
    ]),
    conv_manual_actions: makeUpserter(db, "conv_manual_actions", [
      "id", "location_id", "contact_id", "assigned_to", "action_type", "status", "title", "body",
      "due_at", "completed_at", "payload_json", "created_at", "updated_at",
    ]),
    conv_chat_widgets: makeUpserter(db, "conv_chat_widgets", [
      "id", "location_id", "name", "chat_type", "status", "primary_color", "greeting_message",
      "domains_json", "payload_json", "created_at", "updated_at",
    ]),
    phone_number_pools: makeUpserter(db, "phone_number_pools", [
      "id", "location_id", "name", "pool_type", "swap_target", "forwarding_number", "is_active",
      "payload_json", "created_at", "updated_at",
    ]),
    phone_numbers: makeUpserter(db, "phone_numbers", [
      "id", "location_id", "pool_id", "assigned_user_id", "phone_number", "friendly_name", "provider",
      "number_type", "country_code", "forwarding_number", "voice_enabled", "sms_enabled", "mms_enabled",
      "is_default", "status", "monthly_cost", "payload_json", "created_at", "updated_at",
    ]),
    phone_a2p_status: makeUpserter(db, "phone_a2p_status", [
      "id", "company_id", "location_id", "brand_sid", "campaign_sid", "brand_status", "campaign_status",
      "trust_score", "use_case", "rejection_reason", "submitted_at", "approved_at", "payload_json", "created_at", "updated_at",
    ]),
    calendar_groups: makeUpserter(db, "calendar_groups", [
      "id", "location_id", "name", "description", "slug", "is_active", "payload_json", "created_at", "updated_at",
    ]),
    calendars: makeUpserter(db, "calendars", [
      "id", "location_id", "group_id", "name", "description", "slug", "widget_slug", "calendar_type",
      "event_type", "timezone", "slot_duration", "slot_duration_unit", "slot_interval", "slot_interval_unit",
      "buffer_before", "buffer_after", "is_active", "open_hours_json", "team_members_json", "availability_json",
      "payload_json", "created_at", "updated_at",
    ]),
    calendar_schedules: makeUpserter(db, "calendar_schedules", [
      "id", "location_id", "calendar_id", "user_id", "name", "timezone", "is_default", "rules_json",
      "payload_json", "created_at", "updated_at",
    ]),
    calendar_services: makeUpserter(db, "calendar_services", [
      "id", "location_id", "calendar_id", "name", "description", "duration_minutes", "price", "currency",
      "is_active", "payload_json", "created_at", "updated_at",
    ]),
    calendar_resources: makeUpserter(db, "calendar_resources", [
      "id", "location_id", "calendar_id", "resource_type", "name", "capacity", "quantity", "is_active",
      "payload_json", "created_at", "updated_at",
    ]),
    appointments: makeUpserter(db, "appointments", [
      "id", "location_id", "calendar_id", "contact_id", "assigned_user_id", "service_id", "resource_id",
      "title", "appointment_status", "start_time", "end_time", "timezone", "address", "meeting_location_type",
      "to_notify", "payload_json", "created_at", "updated_at",
    ]),
    appointment_notes: makeUpserter(db, "appointment_notes", [
      "id", "location_id", "appointment_id", "user_id", "body", "payload_json", "created_at", "updated_at",
    ]),
    calendar_block_slots: makeUpserter(db, "calendar_block_slots", [
      "id", "location_id", "calendar_id", "user_id", "title", "start_time", "end_time", "is_recurring",
      "rrule", "payload_json", "created_at", "updated_at",
    ]),
    meeting_rooms: makeUpserter(db, "meeting_rooms", [
      "id", "location_id", "calendar_id", "host_user_id", "name", "slug", "join_url", "provider",
      "max_participants", "recording_enabled", "status", "payload_json", "created_at", "updated_at",
    ]),
    meeting_sessions: makeUpserter(db, "meeting_sessions", [
      "id", "location_id", "room_id", "appointment_id", "contact_id", "status", "started_at", "ended_at",
      "duration_seconds", "participant_count", "recording_url", "transcript_url", "payload_json", "created_at", "updated_at",
    ]),
    workflow_folders: makeUpserter(db, "workflow_folders", [
      "id", "location_id", "parent_folder_id", "name", "payload_json", "created_at", "updated_at",
    ]),
    workflows: makeUpserter(db, "workflows", [
      "id", "location_id", "folder_id", "name", "description", "status", "version", "total_enrolled",
      "active_enrolled", "completed_count", "triggers_json", "nodes_json", "edges_json", "settings_json",
      "payload_json", "created_at", "updated_at",
    ]),
    workflow_enrollments: makeUpserter(db, "workflow_enrollments", [
      "id", "location_id", "workflow_id", "contact_id", "status", "current_node_id", "enrolled_at",
      "completed_at", "next_run_at", "payload_json", "created_at", "updated_at",
    ]),
    workflow_execution_logs: makeUpserter(db, "workflow_execution_logs", [
      "id", "location_id", "workflow_id", "enrollment_id", "contact_id", "node_id", "action_type",
      "status", "message", "duration_ms", "executed_at", "payload_json", "created_at", "updated_at",
    ]),
    automation_campaigns: makeUpserter(db, "automation_campaigns", [
      "id", "location_id", "folder_id", "name", "status", "allow_multiple", "steps_json", "payload_json", "created_at", "updated_at",
    ]),
    product_collections: makeUpserter(db, "product_collections", [
      "id", "location_id", "name", "slug", "description", "image_url", "is_visible", "payload_json", "created_at", "updated_at",
    ]),
    products: makeUpserter(db, "products", [
      "id", "location_id", "collection_id", "name", "description", "product_type", "price", "currency",
      "billing_period", "available_in_store", "is_active", "image_url", "sku", "payload_json", "created_at", "updated_at",
    ]),
    product_prices: makeUpserter(db, "product_prices", [
      "id", "location_id", "product_id", "name", "amount", "compare_at_amount", "currency", "price_type",
      "billing_interval", "interval_count", "trial_days", "setup_fee", "is_active", "payload_json", "created_at", "updated_at",
    ]),
    invoices: makeUpserter(db, "invoices", [
      "id", "location_id", "contact_id", "opportunity_id", "invoice_number", "name", "status", "currency",
      "subtotal", "discount_amount", "tax_amount", "total", "amount_paid", "amount_due", "contact_name",
      "contact_email", "issue_date", "due_date", "paid_at", "notes", "payload_json", "created_at", "updated_at",
    ]),
    invoice_items: makeUpserter(db, "invoice_items", [
      "id", "location_id", "invoice_id", "product_id", "price_id", "name", "description", "quantity",
      "unit_amount", "discount_amount", "tax_rate", "total_amount", "position", "payload_json", "created_at", "updated_at",
    ]),
    invoice_estimates: makeUpserter(db, "invoice_estimates", [
      "id", "location_id", "contact_id", "converted_invoice_id", "estimate_number", "name", "status",
      "currency", "total", "issue_date", "expiry_date", "items_json", "payload_json", "created_at", "updated_at",
    ]),
    invoice_schedules: makeUpserter(db, "invoice_schedules", [
      "id", "location_id", "contact_id", "template_invoice_id", "name", "status", "frequency", "currency",
      "total", "next_run_at", "last_run_at", "auto_send", "payload_json", "created_at", "updated_at",
    ]),
    payment_links: makeUpserter(db, "payment_links", [
      "id", "location_id", "product_id", "price_id", "name", "slug", "url", "amount", "currency",
      "is_active", "payload_json", "created_at", "updated_at",
    ]),
    payment_coupons: makeUpserter(db, "payment_coupons", [
      "id", "location_id", "name", "code", "discount_type", "discount_value", "currency", "usage_limit",
      "usage_count", "status", "starts_at", "expires_at", "payload_json", "created_at", "updated_at",
    ]),
    payment_gift_cards: makeUpserter(db, "payment_gift_cards", [
      "id", "location_id", "contact_id", "code", "currency", "initial_balance", "remaining_balance",
      "status", "expires_at", "payload_json", "created_at", "updated_at",
    ]),
    payment_orders: makeUpserter(db, "payment_orders", [
      "id", "location_id", "contact_id", "invoice_id", "coupon_id", "payment_link_id", "order_number",
      "status", "fulfillment_status", "currency", "subtotal", "discount_amount", "tax_amount", "total_amount",
      "source_type", "payload_json", "created_at", "updated_at",
    ]),
    payment_subscriptions: makeUpserter(db, "payment_subscriptions", [
      "id", "location_id", "contact_id", "product_id", "price_id", "provider", "provider_subscription_id",
      "status", "currency", "amount", "billing_interval", "current_period_start", "current_period_end",
      "canceled_at", "payload_json", "created_at", "updated_at",
    ]),
    payment_transactions: makeUpserter(db, "payment_transactions", [
      "id", "location_id", "contact_id", "order_id", "invoice_id", "subscription_id", "provider", "charge_id",
      "payment_method", "status", "currency", "amount", "refunded_amount", "fee_amount", "charged_at",
      "payload_json", "created_at", "updated_at",
    ]),
    proposals_documents: makeUpserter(db, "proposals_documents", [
      "id", "location_id", "contact_id", "opportunity_id", "created_by", "name", "doc_type", "status",
      "total_value", "currency", "sent_at", "signed_at", "payload_json", "created_at", "updated_at",
    ]),
    domains: makeUpserter(db, "domains", [
      "id", "location_id", "domain", "ssl_status", "dns_status", "is_primary", "payload_json", "created_at", "updated_at",
    ]),
    funnels: makeUpserter(db, "funnels", [
      "id", "location_id", "domain_id", "name", "funnel_type", "status", "domain_name", "favicon_url",
      "payload_json", "created_at", "updated_at",
    ]),
    funnel_pages: makeUpserter(db, "funnel_pages", [
      "id", "location_id", "funnel_id", "name", "path_url", "step_position", "page_type", "views_count",
      "optins_count", "is_published", "payload_json", "created_at", "updated_at",
    ]),
    forms: makeUpserter(db, "forms", [
      "id", "location_id", "name", "submit_button_text", "submissions_count", "fields_json", "settings_json",
      "is_active", "payload_json", "created_at", "updated_at",
    ]),
    form_submissions: makeUpserter(db, "form_submissions", [
      "id", "location_id", "form_id", "contact_id", "name", "email", "phone", "others_json", "payload_json", "created_at", "updated_at",
    ]),
    surveys: makeUpserter(db, "surveys", [
      "id", "location_id", "name", "submissions_count", "slides_json", "settings_json", "is_active",
      "payload_json", "created_at", "updated_at",
    ]),
    survey_submissions: makeUpserter(db, "survey_submissions", [
      "id", "location_id", "survey_id", "contact_id", "name", "email", "phone", "others_json", "payload_json", "created_at", "updated_at",
    ]),
    blogs: makeUpserter(db, "blogs", [
      "id", "location_id", "domain_id", "name", "slug", "description", "status", "payload_json", "created_at", "updated_at",
    ]),
    blog_posts: makeUpserter(db, "blog_posts", [
      "id", "location_id", "blog_id", "author_id", "title", "slug", "excerpt", "content_html", "status",
      "published_at", "scheduled_at", "tags_json", "payload_json", "created_at", "updated_at",
    ]),
    url_redirects: makeUpserter(db, "url_redirects", [
      "id", "location_id", "domain_id", "domain_name", "path", "target", "redirect_action", "http_status",
      "payload_json", "created_at", "updated_at",
    ]),
    chat_widget_configs: makeUpserter(db, "chat_widget_configs", [
      "id", "location_id", "name", "widget_type", "primary_color", "bubble_heading", "bubble_message",
      "is_active", "settings_json", "payload_json", "created_at", "updated_at",
    ]),
    email_templates: makeUpserter(db, "email_templates", [
      "id", "location_id", "parent_folder_id", "item_type", "name", "editor_type", "subject_line",
      "preview_text", "from_name", "from_email", "editor_content", "archived", "deleted", "payload_json", "created_at", "updated_at",
    ]),
    email_campaigns: makeUpserter(db, "email_campaigns", [
      "id", "location_id", "template_id", "name", "subject", "from_name", "from_email", "status",
      "recipients_count", "open_rate", "click_rate", "bounce_rate", "scheduled_at", "sent_at", "payload_json", "created_at", "updated_at",
    ]),
    social_posts: makeUpserter(db, "social_posts", [
      "id", "location_id", "created_by", "platform", "status", "content", "media_urls_json", "scheduled_at",
      "published_at", "payload_json", "created_at", "updated_at",
    ]),
    brand_boards: makeUpserter(db, "brand_boards", [
      "id", "location_id", "name", "is_default", "logos_json", "colors_json", "fonts_json", "voice_json",
      "payload_json", "created_at", "updated_at",
    ]),
    countdown_timers: makeUpserter(db, "countdown_timers", [
      "id", "location_id", "name", "timer_type", "status", "ends_at", "duration_seconds", "redirect_url",
      "payload_json", "created_at", "updated_at",
    ]),
    qr_codes: makeUpserter(db, "qr_codes", [
      "id", "location_id", "name", "qr_type", "target_value", "scan_count", "style_json", "payload_json", "created_at", "updated_at",
    ]),
    knowledge_bases: makeUpserter(db, "knowledge_bases", [
      "id", "location_id", "name", "description", "status", "source_count", "payload_json", "created_at", "updated_at",
    ]),
    kb_sources: makeUpserter(db, "kb_sources", [
      "id", "location_id", "knowledge_base_id", "source_type", "title", "source_url", "content_text",
      "sync_status", "last_synced_at", "payload_json", "created_at", "updated_at",
    ]),
    kb_faqs: makeUpserter(db, "kb_faqs", [
      "id", "location_id", "knowledge_base_id", "question", "answer", "is_active", "payload_json", "created_at", "updated_at",
    ]),
    ai_agents: makeUpserter(db, "ai_agents", [
      "id", "location_id", "knowledge_base_id", "kind", "name", "status", "model", "voice", "phone_number",
      "system_prompt", "calls_handled", "conversations_handled", "bookings_made", "runs_count", "payload_json", "created_at", "updated_at",
    ]),
    conv_ai_agents: makeUpserter(db, "conv_ai_agents", [
      "id", "location_id", "ai_agent_id", "knowledge_base_id", "name", "mode", "channels_json", "business_name",
      "max_messages", "sleep_minutes", "is_primary", "payload_json", "created_at", "updated_at",
    ]),
    voice_ai_call_logs: makeUpserter(db, "voice_ai_call_logs", [
      "id", "location_id", "ai_agent_id", "contact_id", "message_id", "direction", "call_status",
      "duration_seconds", "sentiment", "summary", "transcript_text", "recording_url", "booked_appointment",
      "payload_json", "created_at", "updated_at",
    ]),
    certificate_templates: makeUpserter(db, "certificate_templates", [
      "id", "location_id", "name", "template_type", "is_active", "design_json", "payload_json", "created_at", "updated_at",
    ]),
    courses: makeUpserter(db, "courses", [
      "id", "location_id", "certificate_template_id", "title", "slug", "description", "status", "learners_count",
      "modules_count", "lessons_count", "price", "currency", "thumbnail_url", "payload_json", "created_at", "updated_at",
    ]),
    course_lessons: makeUpserter(db, "course_lessons", [
      "id", "location_id", "course_id", "module_name", "title", "lesson_type", "position", "duration_seconds",
      "content_url", "body_html", "is_published", "payload_json", "created_at", "updated_at",
    ]),
    course_offers: makeUpserter(db, "course_offers", [
      "id", "location_id", "course_id", "title", "price", "currency", "offer_type", "status", "payload_json", "created_at", "updated_at",
    ]),
    course_enrollments: makeUpserter(db, "course_enrollments", [
      "id", "location_id", "course_id", "offer_id", "contact_id", "status", "progress_percent",
      "enrolled_at", "completed_at", "payload_json", "created_at", "updated_at",
    ]),
    community_groups: makeUpserter(db, "community_groups", [
      "id", "location_id", "owner_user_id", "name", "slug", "description", "visibility", "member_count",
      "status", "payload_json", "created_at", "updated_at",
    ]),
    community_posts: makeUpserter(db, "community_posts", [
      "id", "location_id", "group_id", "author_contact_id", "author_user_id", "title", "body", "channel_name",
      "likes_count", "comments_count", "is_pinned", "status", "payload_json", "created_at", "updated_at",
    ]),
    reviews: makeUpserter(db, "reviews", [
      "id", "location_id", "contact_id", "source", "author_name", "rating", "review_text", "reply_text",
      "replied_at", "status", "payload_json", "created_at", "updated_at",
    ]),
    review_requests: makeUpserter(db, "review_requests", [
      "id", "location_id", "contact_id", "review_id", "channel", "status", "sent_at", "clicked_at",
      "payload_json", "created_at", "updated_at",
    ]),
    reputation_listings: makeUpserter(db, "reputation_listings", [
      "id", "location_id", "directory", "listing_url", "sync_status", "nap_score", "last_checked_at",
      "payload_json", "created_at", "updated_at",
    ]),
    media_files: makeUpserter(db, "media_files", [
      "id", "location_id", "folder_id", "uploaded_by", "name", "media_type", "mime_type", "size_bytes",
      "url", "alt_text", "payload_json", "created_at", "updated_at",
    ]),
    marketplace_apps: makeUpserter(db, "marketplace_apps", [
      "id", "company_id", "name", "slug", "client_id", "category", "description", "distribution_type",
      "status", "scopes_json", "redirect_uris_json", "payload_json", "created_at", "updated_at",
    ]),
    marketplace_installations: makeUpserter(db, "marketplace_installations", [
      "id", "app_id", "company_id", "location_id", "installed_by", "status", "granted_scopes_json",
      "installed_at", "uninstalled_at", "payload_json", "created_at", "updated_at",
    ]),
    webhooks: makeUpserter(db, "webhooks", [
      "id", "company_id", "location_id", "app_id", "target_url", "events_json", "signing_secret",
      "is_active", "payload_json", "created_at", "updated_at",
    ]),
    webhook_deliveries: makeUpserter(db, "webhook_deliveries", [
      "id", "webhook_id", "location_id", "event_type", "event_id", "attempt_number", "http_status",
      "status", "duration_ms", "error_message", "request_body", "response_body", "delivered_at",
      "payload_json", "created_at", "updated_at",
    ]),
    saas_plans: makeUpserter(db, "saas_plans", [
      "id", "company_id", "name", "monthly_price", "yearly_price", "currency", "sub_accounts_limit",
      "sms_markup", "email_markup", "ai_enabled", "is_active", "features_json", "payload_json", "created_at", "updated_at",
    ]),
    snapshots: makeUpserter(db, "snapshots", [
      "id", "company_id", "source_location_id", "name", "snapshot_type", "workflows_count", "funnels_count",
      "calendars_count", "forms_count", "payload_json", "created_at", "updated_at",
    ]),
    snapshot_deployments: makeUpserter(db, "snapshot_deployments", [
      "id", "snapshot_id", "company_id", "target_location_id", "deployed_by", "status", "conflict_policy",
      "started_at", "completed_at", "summary_json", "payload_json", "created_at", "updated_at",
    ]),
    wallet_transactions: makeUpserter(db, "wallet_transactions", [
      "id", "company_id", "location_id", "created_by", "tx_type", "amount", "currency", "balance_after",
      "description", "status", "reference_id", "payload_json", "created_at", "updated_at",
    ]),
    reporting_dashboards: makeUpserter(db, "reporting_dashboards", [
      "id", "location_id", "created_by", "name", "description", "is_default", "visibility", "widgets_json",
      "payload_json", "created_at", "updated_at",
    ]),
    reporting_reports: makeUpserter(db, "reporting_reports", [
      "id", "location_id", "dashboard_id", "created_by", "name", "report_type", "schedule_cron",
      "last_run_at", "config_json", "payload_json", "created_at", "updated_at",
    ]),
    catalog_resources: makeUpserter(db, "catalog_resources", [
      "id", "company_id", "location_id", "resource_type", "external_id", "name", "status", "payload_json", "created_at", "updated_at",
    ]),
  };

  function syncPrincipal(doc) {
    if (!doc?.id) return;
    const meta = doc.meta && typeof doc.meta === "object" ? doc.meta : {};
    const createdAt = toIso(doc.createdAt);
    const updatedAt = toIso(doc.updatedAt ?? doc.createdAt);
    if (doc.kind === "company") {
      let slug = optStr(meta.slug);
      if (slug) {
        const clash = db.prepare("SELECT id FROM companies WHERE slug = ? AND id != ?").get(slug, doc.id);
        if (clash) slug = `${slug}-${doc.id}`;
      }
      up.companies([
        doc.id,
        str(doc.name, doc.id),
        slug,
        optStr(meta.domain),
        optStr(meta.email),
        optStr(meta.phone),
        str(meta.timezone, "UTC"),
        str(meta.currency, "USD"),
        enumVal(meta.planTier ?? meta.plan_tier, ["starter", "unlimited", "pro", "agency", "enterprise", "saas"], "agency"),
        enumVal(meta.status, ["active", "trial", "suspended", "cancelled", "archived"], "active"),
        optStr(meta.logoUrl ?? meta.logo_url),
        optStr(meta.website),
        optStr(meta.address ?? meta.addressLine1),
        optStr(meta.city),
        optStr(meta.state),
        optStr(meta.country),
        optStr(meta.postalCode ?? meta.postal_code),
        toJson(meta.settings, "{}"),
        toJson(doc),
        createdAt,
        updatedAt,
      ]);
    } else if (doc.kind === "location") {
      const companyId = e.ensureCompany(meta.companyId ?? doc.parentId ?? DEFAULT_COMPANY_ID);
      up.locations([
        doc.id,
        companyId,
        str(doc.name, doc.id),
        optStr(meta.slug),
        optStr(meta.domain),
        optStr(meta.email),
        optStr(meta.phone),
        optStr(meta.website),
        str(meta.timezone, "UTC"),
        str(meta.currency, "USD"),
        optStr(meta.city),
        optStr(meta.state),
        optStr(meta.country),
        optStr(meta.address ?? meta.addressLine1),
        optStr(meta.postalCode ?? meta.postal_code),
        optStr(meta.saasPlanId ?? meta.saas_plan_id),
        enumVal(meta.status, ["active", "inactive", "suspended", "pending", "archived"], "active"),
        toIntBool(meta.settings?.allowDuplicateContact ?? meta.allowDuplicateContact, 0),
        toJson(meta.settings, "{}"),
        toJson(doc),
        createdAt,
        updatedAt,
      ]);
    }
  }

  function syncContactTags(locationId, contactId, tags) {
    if (!Array.isArray(tags)) return;
    const keptTagIds = new Set();
    const ts = nowIso();
    for (const raw of tags) {
      const name = str(typeof raw === "string" ? raw : raw?.name).trim();
      if (!name) continue;
      const tagId = e.ensureTag(locationId, name, typeof raw === "object" ? raw?.id : null);
      if (!tagId) continue;
      keptTagIds.add(tagId);
      const exists = db.prepare("SELECT id FROM contact_tags WHERE contact_id = ? AND tag_id = ?").get(contactId, tagId);
      if (!exists) {
        up.contact_tags([hashId("ctg", `${contactId}:${tagId}`), locationId, contactId, tagId, "{}", ts, ts]);
      }
    }
    const current = db.prepare("SELECT id, tag_id FROM contact_tags WHERE contact_id = ?").all(contactId);
    const delStmt = db.prepare("DELETE FROM contact_tags WHERE id = ?");
    for (const row of current) {
      if (!keptTagIds.has(row.tag_id)) delStmt.run(row.id);
    }
  }

  function syncContactCustomFields(locationId, contactId, customFields) {
    if (!Array.isArray(customFields)) return;
    const keptFieldIds = new Set();
    const ts = nowIso();
    for (const entry of customFields) {
      if (!entry || typeof entry !== "object") continue;
      const fieldId = e.ensureCustomField(
        entry.id ?? entry.customFieldId ?? entry.custom_field_id,
        locationId,
        entry.name ?? entry.key ?? entry.id,
        "contact",
        entry.fieldKey ?? entry.key,
      );
      if (!fieldId) continue;
      keptFieldIds.add(fieldId);
      const val = entry.value ?? entry.field_value ?? null;
      const fieldValue = val === null || val === undefined ? null : (typeof val === "object" ? JSON.stringify(val) : String(val));
      const valueJson = typeof val === "object" && val !== null ? JSON.stringify(val) : null;
      const existing = db
        .prepare("SELECT id FROM contact_custom_field_values WHERE contact_id = ? AND custom_field_id = ?")
        .get(contactId, fieldId);
      const rowId = existing?.id ?? hashId("cfv", `${contactId}:${fieldId}`);
      up.contact_custom_field_values([rowId, locationId, contactId, fieldId, fieldValue, valueJson, toJson(entry), ts, ts]);
    }
    const current = db.prepare("SELECT id, custom_field_id FROM contact_custom_field_values WHERE contact_id = ?").all(contactId);
    const delStmt = db.prepare("DELETE FROM contact_custom_field_values WHERE id = ?");
    for (const row of current) {
      if (!keptFieldIds.has(row.custom_field_id)) delStmt.run(row.id);
    }
  }

  function syncPipelineStages(locationId, pipelineId, stages) {
    if (!Array.isArray(stages)) return;
    const keptIds = new Set();
    const ts = nowIso();
    const findStageOwner = db.prepare("SELECT pipeline_id FROM pipeline_stages WHERE id = ?");
    stages.forEach((st, idx) => {
      if (!st || typeof st !== "object") return;
      let sid = optStr(st.id) ?? hashId("stg", `${pipelineId}:${idx}:${st.name ?? idx}`);
      const existing = findStageOwner.get(sid);
      if (existing && existing.pipeline_id !== pipelineId) {
        sid = hashId("stg", `${pipelineId}:${sid}`);
      }
      keptIds.add(sid);
      up.pipeline_stages([
        sid,
        locationId,
        pipelineId,
        str(st.name, `Stage ${idx + 1}`),
        toInt(st.position, idx),
        toIntBool(st.showInFunnel ?? st.show_in_funnel, 1),
        toIntBool(st.showInPieChart ?? st.show_in_pie_chart, 1),
        st.winProbability !== undefined ? toNum(st.winProbability, null) : null,
        toJson(st),
        toIso(st.createdAt, ts),
        toIso(st.updatedAt, ts),
      ]);
    });
    const current = db.prepare("SELECT id FROM pipeline_stages WHERE pipeline_id = ?").all(pipelineId);
    const delStmt = db.prepare("DELETE FROM pipeline_stages WHERE id = ?");
    for (const row of current) {
      if (!keptIds.has(row.id)) delStmt.run(row.id);
    }
  }

  function syncInvoiceItems(locationId, invoiceId, items) {
    if (!Array.isArray(items)) return;
    const keptIds = new Set();
    const ts = nowIso();
    const findItemOwner = db.prepare("SELECT invoice_id FROM invoice_items WHERE id = ?");
    items.forEach((it, idx) => {
      if (!it || typeof it !== "object") return;
      let iid = optStr(it.id) ?? hashId("ivit", `${invoiceId}:${idx}:${it.name ?? idx}`);
      const existing = findItemOwner.get(iid);
      if (existing && existing.invoice_id !== invoiceId) {
        iid = hashId("ivit", `${invoiceId}:${iid}`);
      }
      keptIds.add(iid);
      const qty = toNum(it.quantity ?? it.qty, 1);
      const unitAmt = toNum(it.unitAmount ?? it.unit_amount ?? it.amount ?? it.price, 0);
      const discountAmt = toNum(it.discountAmount ?? it.discount_amount, 0);
      const taxRate = toNum(it.taxRate ?? it.tax_rate, 0);
      const totalAmt = toNum(it.totalAmount ?? it.total_amount ?? it.total, qty * unitAmt - discountAmt);
      const productId = it.productId || it.product_id ? e.ensureProduct(it.productId ?? it.product_id, locationId) : null;
      const priceId = it.priceId || it.price_id ? e.ensureProductPrice(it.priceId ?? it.price_id, productId, locationId) : null;
      up.invoice_items([
        iid,
        locationId,
        invoiceId,
        productId,
        priceId,
        str(it.name, `Item ${idx + 1}`),
        str(it.description),
        qty,
        unitAmt,
        discountAmt,
        taxRate,
        totalAmt,
        toInt(it.position, idx),
        toJson(it),
        toIso(it.createdAt, ts),
        toIso(it.updatedAt, ts),
      ]);
    });
    const current = db.prepare("SELECT id FROM invoice_items WHERE invoice_id = ?").all(invoiceId);
    const delStmt = db.prepare("DELETE FROM invoice_items WHERE id = ?");
    for (const row of current) {
      if (!keptIds.has(row.id)) delStmt.run(row.id);
    }
  }

  function syncFunnelPages(locationId, funnelId, steps) {
    if (!Array.isArray(steps)) return;
    const keptIds = new Set();
    const ts = nowIso();
    const findPageOwner = db.prepare("SELECT funnel_id FROM funnel_pages WHERE id = ?");
    steps.forEach((st, idx) => {
      if (!st || typeof st !== "object") return;
      let pid = optStr(st.id) ?? hashId("fpg", `${funnelId}:${idx}:${st.name ?? idx}`);
      const existing = findPageOwner.get(pid);
      if (existing && existing.funnel_id !== funnelId) {
        pid = hashId("fpg", `${funnelId}:${pid}`);
      }
      keptIds.add(pid);
      up.funnel_pages([
        pid,
        locationId,
        funnelId,
        str(st.name, `Page ${idx + 1}`),
        str(st.pathUrl ?? st.path_url ?? st.url, "/"),
        toInt(st.stepPosition ?? st.step_position ?? st.position, idx),
        enumVal(
          st.pageType ?? st.page_type ?? st.type,
          ["optin", "sales", "vsl", "booking", "checkout", "upsell", "downsell", "thank_you", "page"],
          "page",
          { "opt-in": "optin", thankyou: "thank_you", "thank you": "thank_you" },
        ),
        toInt(st.viewsCount ?? st.views_count ?? st.views, 0),
        toInt(st.optinsCount ?? st.optins_count ?? st.optins, 0),
        toIntBool(st.isPublished ?? st.is_published, 1),
        toJson(st),
        toIso(st.createdAt, ts),
        toIso(st.updatedAt, ts),
      ]);
    });
    const current = db.prepare("SELECT id FROM funnel_pages WHERE funnel_id = ?").all(funnelId);
    const delStmt = db.prepare("DELETE FROM funnel_pages WHERE id = ?");
    for (const row of current) {
      if (!keptIds.has(row.id)) delStmt.run(row.id);
    }
  }

  // Handle secondary UNIQUE constraints cleanly by resolving/checking before insert
  function resolveUnique(table, whereCols, values, docId) {
    const cond = whereCols.map((c) => `${c} = ?`).join(" AND ");
    const clash = db.prepare(`SELECT id FROM ${table} WHERE ${cond} AND id != ?`).get(...values, docId);
    return clash ? clash.id : null;
  }

  const handlers = {
    principals: {
      table: null,
      upsert: syncPrincipal,
      remove: (id) => {
        db.prepare("DELETE FROM companies WHERE id = ?").run(String(id));
        db.prepare("DELETE FROM locations WHERE id = ?").run(String(id));
      },
      clear: () => {
        // Handled cleanly by reset
      },
    },
    location_meta: {
      table: null,
      upsert: (doc) => {
        if (!doc?.id) return;
        const exists = db.prepare("SELECT id FROM locations WHERE id = ?").get(String(doc.id));
        if (!exists) return;
        const sets = [];
        const params = [];
        if (doc.saasPlanId !== undefined) {
          sets.push("saas_plan_id = ?");
          params.push(optStr(doc.saasPlanId));
        }
        if (doc.status !== undefined) {
          sets.push("status = ?");
          params.push(enumVal(doc.status, ["active", "inactive", "suspended", "pending", "archived"], "active"));
        }
        if (sets.length > 0) {
          sets.push("updated_at = ?");
          params.push(nowIso(), String(doc.id));
          db.prepare(`UPDATE locations SET ${sets.join(", ")} WHERE id = ?`).run(...params);
        }
      },
      remove: () => {},
      clear: () => {},
    },
    companies: {
      table: "companies",
      upsert: (d) => {
        let slug = optStr(d.slug);
        if (slug && resolveUnique("companies", ["slug"], [slug], d.id)) slug = `${slug}-${d.id}`;
        up.companies([
          d.id, str(d.name, d.id), slug, optStr(d.domain), optStr(d.email), optStr(d.phone),
          str(d.timezone, "UTC"), str(d.currency, "USD"),
          enumVal(d.planTier ?? d.plan_tier, ["starter", "unlimited", "pro", "agency", "enterprise", "saas"], "agency"),
          enumVal(d.status, ["active", "trial", "suspended", "cancelled", "archived"], "active"),
          optStr(d.logoUrl ?? d.logo_url), optStr(d.website), optStr(d.addressLine1 ?? d.address),
          optStr(d.city), optStr(d.state), optStr(d.country), optStr(d.postalCode ?? d.postal_code),
          toJson(d.settings, "{}"), toJson(d), toIso(d.createdAt ?? d.dateAdded), toIso(d.updatedAt ?? d.dateUpdated),
        ]);
      },
    },
    locations: {
      table: "locations",
      upsert: (d) => {
        const companyId = e.ensureCompany(d.companyId ?? d.company_id ?? DEFAULT_COMPANY_ID);
        up.locations([
          d.id, companyId, str(d.name, d.id), optStr(d.slug), optStr(d.domain), optStr(d.email), optStr(d.phone),
          optStr(d.website), str(d.timezone, "UTC"), str(d.currency, "USD"), optStr(d.city), optStr(d.state),
          optStr(d.country), optStr(d.addressLine1 ?? d.address), optStr(d.postalCode ?? d.postal_code),
          optStr(d.saasPlanId ?? d.saas_plan_id),
          enumVal(d.status, ["active", "inactive", "suspended", "pending", "archived"], "active"),
          toIntBool(d.allowDuplicateContact ?? d.settings?.allowDuplicateContact, 0),
          toJson(d.settings, "{}"), toJson(d), toIso(d.createdAt ?? d.dateAdded), toIso(d.updatedAt ?? d.dateUpdated),
        ]);
      },
    },
    users: {
      table: "users",
      upsert: (d) => {
        const locationId = d.locationId || d.location_id ? e.ensureLocation(d.locationId ?? d.location_id) : null;
        const companyId = d.companyId || d.company_id ? e.ensureCompany(d.companyId ?? d.company_id) : null;
        const firstName = str(d.firstName ?? d.first_name);
        const lastName = str(d.lastName ?? d.last_name);
        const fullName = str(d.name, [firstName, lastName].filter(Boolean).join(" ").trim() || d.email || d.id);
        const roleRaw = d.role ?? d.roles?.role;
        const acctRaw = d.accountType ?? d.account_type ?? d.roles?.type;
        up.users([
          d.id, companyId, locationId, firstName, lastName, fullName,
          str(d.email, `${d.id}@local.test`), str(d.phone),
          enumVal(roleRaw, ["owner", "agency_admin", "admin", "manager", "user", "staff", "viewer"], "user"),
          enumVal(acctRaw, ["agency", "account"], "account"),
          enumVal(d.status, ["active", "invited", "suspended", "disabled", "deleted"], "active"),
          optStr(d.avatarUrl ?? d.avatar_url), optStr(d.timezone),
          toJson(d.permissions, "{}"), toJson(d),
          toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    location_users: {
      table: "location_users",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const uid = e.ensureUser(d.userId ?? d.user_id, lid);
        if (!uid) return;
        const clash = resolveUnique("location_users", ["location_id", "user_id"], [lid, uid], d.id);
        up.location_users([
          clash ?? d.id, lid, uid,
          enumVal(d.role, ["owner", "agency_admin", "admin", "manager", "user", "staff", "viewer"], "user"),
          toIntBool(d.isPrimary ?? d.is_primary, 0),
          enumVal(d.status, ["active", "invited", "suspended", "removed"], "active"),
          toJson(d.permissions, "{}"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    businesses: {
      table: "businesses",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.businesses([
          d.id, lid, str(d.name, d.id), optStr(d.email), optStr(d.phone), optStr(d.website),
          optStr(d.address), optStr(d.city), optStr(d.state), optStr(d.postalCode ?? d.postal_code),
          optStr(d.country), optStr(d.description),
          enumVal(d.status, ["active", "inactive", "archived"], "active"),
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    contacts: {
      table: "contacts",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const businessId = d.businessId || d.business_id ? e.ensureBusiness(d.businessId ?? d.business_id, lid) : null;
        const assignedTo = d.assignedTo || d.assigned_to ? e.ensureUser(d.assignedTo ?? d.assigned_to, lid) : null;
        const firstName = str(d.firstName ?? d.first_name);
        const lastName = str(d.lastName ?? d.last_name);
        const fullName = str(
          d.full_name ?? d.contactName ?? d.name,
          [firstName, lastName].filter(Boolean).join(" ").trim() || str(d.email || d.phone),
        );
        up.contacts([
          d.id, lid, businessId, firstName, lastName, fullName,
          str(d.companyName ?? d.company_name), str(d.email), str(d.phone),
          str(d.source, "GoHighLevel"),
          enumVal(d.type ?? d.contactType ?? d.contact_type, ["lead", "customer", "prospect", "vendor", "partner", "other"], "lead"),
          optStr(d.timezone), toIntBool(d.dnd, 0), toJson(d.dndSettings ?? d.dnd_settings, "{}"),
          assignedTo, optStr(d.address1 ?? d.address), optStr(d.city), optStr(d.state),
          optStr(d.country), optStr(d.postalCode ?? d.postal_code), optStr(d.website),
          optStr(d.dateOfBirth ?? d.date_of_birth), toNum(d.leadScore ?? d.lead_score ?? d.score, 0),
          optStr(d.lastActivity ?? d.lastActivityAt ?? d.last_activity_at),
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
        syncContactTags(lid, d.id, d.tags);
        syncContactCustomFields(lid, d.id, d.customFields ?? d.custom_fields);
      },
    },
    tags: {
      table: "tags",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const name = str(d.name, d.id).trim();
        const clash = resolveUnique("tags", ["location_id", "name"], [lid, name], d.id);
        up.tags([
          clash ?? d.id, lid, name, optStr(d.category ?? d.categoryId), optStr(d.color),
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    contact_tags: {
      table: "contact_tags",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = e.ensureContact(d.contactId ?? d.contact_id, lid);
        const tid = d.tagId || d.tag_id
          ? e.ensureTag(lid, d.tagName ?? d.tagId ?? d.tag_id, d.tagId ?? d.tag_id)
          : e.ensureTag(lid, d.name);
        if (!cid || !tid) return;
        const clash = resolveUnique("contact_tags", ["contact_id", "tag_id"], [cid, tid], d.id);
        up.contact_tags([clash ?? d.id, lid, cid, tid, toJson(d), toIso(d.createdAt), toIso(d.updatedAt)]);
      },
    },
    notes: {
      table: "contact_notes",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = e.ensureContact(d.contactId ?? d.contact_id, lid);
        if (!cid) return;
        const uid = d.userId || d.user_id ? e.ensureUser(d.userId ?? d.user_id, lid) : null;
        up.contact_notes([
          d.id, lid, cid, uid, str(d.body ?? d.note), toIntBool(d.pinned, 0),
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    tasks: {
      table: "contact_tasks",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = e.ensureContact(d.contactId ?? d.contact_id, lid);
        if (!cid) return;
        const assignedTo = d.assignedTo || d.assigned_to ? e.ensureUser(d.assignedTo ?? d.assigned_to, lid) : null;
        up.contact_tasks([
          d.id, lid, cid, assignedTo, str(d.title, "Task"), str(d.body),
          toIso(d.dueDate ?? d.due_date), toIntBool(d.completed, 0), optStr(d.completedAt ?? d.completed_at),
          enumVal(d.priority, ["low", "medium", "high", "urgent"], "medium"),
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    contact_followers: {
      table: "contact_followers",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = e.ensureContact(d.contactId ?? d.contact_id, lid);
        const uid = e.ensureUser(d.userId ?? d.user_id, lid);
        if (!cid || !uid) return;
        const clash = resolveUnique("contact_followers", ["contact_id", "user_id"], [cid, uid], d.id);
        up.contact_followers([clash ?? d.id, lid, cid, uid, toJson(d), toIso(d.createdAt), toIso(d.updatedAt)]);
      },
    },
    smart_lists: {
      table: "smart_lists",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const createdBy = d.createdBy || d.created_by ? e.ensureUser(d.createdBy ?? d.created_by, lid) : null;
        up.smart_lists([
          d.id, lid, createdBy, str(d.name, "Smart List"), str(d.description),
          toJson(d.filters, "[]"), toJson(d.columns, "[]"), optStr(d.sortBy ?? d.sort_by),
          enumVal(d.sortDirection ?? d.sort_direction, ["asc", "desc"], "desc"),
          toIntBool(d.isShared ?? d.is_shared, 0), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    custom_fields: {
      table: "custom_fields",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const model = enumVal(d.model, ["contact", "opportunity", "company", "custom_object"], "contact");
        const fieldKey = str(d.fieldKey ?? d.field_key ?? d.key ?? d.id);
        const clash = resolveUnique("custom_fields", ["location_id", "model", "field_key"], [lid, model, fieldKey], d.id);
        const allowedTypes = [
          "TEXT", "LARGE_TEXT", "NUMERICAL", "PHONE", "MONETORY", "MONETARY",
          "CHECKBOX", "SINGLE_OPTIONS", "MULTIPLE_OPTIONS", "FLOAT", "TIME",
          "DATE", "TEXTBOX_LIST", "FILE_UPLOAD", "SIGNATURE", "RADIO",
        ];
        up.custom_fields([
          clash ?? d.id, lid, str(d.name, fieldKey), fieldKey, model,
          enumVal(d.dataType ?? d.data_type, allowedTypes, "TEXT", { NUMBER: "NUMERICAL", SELECT: "SINGLE_OPTIONS", MULTI_SELECT: "MULTIPLE_OPTIONS", TEXTAREA: "LARGE_TEXT", EMAIL: "TEXT" }, true),
          str(d.placeholder), toInt(d.position, 0), optStr(d.parentId ?? d.parent_id),
          toIntBool(d.isRequired ?? d.is_required, 0),
          toJson(d.picklistOptions ?? d.picklist_options ?? d.options, "[]"),
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    contact_custom_field_values: {
      table: "contact_custom_field_values",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = e.ensureContact(d.contactId ?? d.contact_id, lid);
        const fid = e.ensureCustomField(d.customFieldId ?? d.custom_field_id, lid);
        if (!cid || !fid) return;
        const clash = resolveUnique("contact_custom_field_values", ["contact_id", "custom_field_id"], [cid, fid], d.id);
        up.contact_custom_field_values([
          clash ?? d.id, lid, cid, fid, optStr(d.fieldValue ?? d.field_value ?? d.value),
          d.valueJson ? toJson(d.valueJson) : null, toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    custom_values: {
      table: "custom_values",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const fieldKey = str(d.fieldKey ?? d.field_key ?? d.key ?? d.id);
        const clash = resolveUnique("custom_values", ["location_id", "field_key"], [lid, fieldKey], d.id);
        up.custom_values([
          clash ?? d.id, lid, str(d.name, fieldKey), fieldKey, str(d.value),
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    custom_objects: {
      table: "custom_objects",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const objectKey = str(d.objectKey ?? d.object_key ?? d.key ?? d.id);
        const clash = resolveUnique("custom_objects", ["location_id", "object_key"], [lid, objectKey], d.id);
        up.custom_objects([
          clash ?? d.id, lid, objectKey,
          str(d.singularLabel ?? d.labels?.singular, objectKey),
          str(d.pluralLabel ?? d.labels?.plural, `${objectKey}s`),
          str(d.primaryDisplayProperty ?? d.primary_display_property, "name"),
          str(d.description), toJson(d.fields, "[]"),
          enumVal(d.status, ["active", "archived"], "active"),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    custom_object_records: {
      table: "custom_object_records",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const oid = e.ensureCustomObject(d.customObjectId ?? d.custom_object_id ?? d.objectId ?? d.objectKey, lid);
        if (!oid) return;
        const ownerId = d.ownerId || d.owner_id ? e.ensureUser(d.ownerId ?? d.owner_id, lid) : null;
        up.custom_object_records([
          d.id, lid, oid, ownerId, str(d.displayName ?? d.display_name ?? d.name),
          toJson(d.properties, "{}"), enumVal(d.status, ["active", "archived", "deleted"], "active"),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    associations: {
      table: "associations",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const assocKey = str(d.associationKey ?? d.association_key ?? d.key ?? d.id);
        const clash = resolveUnique("associations", ["location_id", "association_key"], [lid, assocKey], d.id);
        up.associations([
          clash ?? d.id, lid, assocKey,
          str(d.firstObjectKey ?? d.first_object_key, "contact"),
          str(d.secondObjectKey ?? d.second_object_key, "custom_object"),
          str(d.firstObjectLabel ?? d.first_object_label),
          str(d.secondObjectLabel ?? d.second_object_label),
          enumVal(d.associationType ?? d.association_type, ["SYSTEM_DEFINED", "USER_DEFINED"], "USER_DEFINED", {}, true),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    association_relations: {
      table: "association_relations",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const aid = e.ensureAssociation(d.associationId ?? d.association_id, lid);
        if (!aid) return;
        const first = str(d.firstRecordId ?? d.first_record_id);
        const second = str(d.secondRecordId ?? d.second_record_id);
        const clash = resolveUnique("association_relations", ["association_id", "first_record_id", "second_record_id"], [aid, first, second], d.id);
        up.association_relations([clash ?? d.id, lid, aid, first, second, toJson(d), toIso(d.createdAt), toIso(d.updatedAt)]);
      },
    },
    scoring_profiles: {
      table: "scoring_profiles",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.scoring_profiles([
          d.id, lid, str(d.name, "Scoring Profile"), str(d.description),
          enumVal(d.targetObject ?? d.target_object, ["contact", "opportunity", "company"], "contact"),
          toJson(d.rules, "[]"), toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    deleted_contacts: {
      table: "deleted_contacts",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const deletedBy = d.deletedBy || d.deleted_by ? e.ensureUser(d.deletedBy ?? d.deleted_by, lid) : null;
        up.deleted_contacts([
          d.id, lid, str(d.originalContactId ?? d.original_contact_id ?? d.contactId ?? d.id),
          deletedBy, optStr(d.email), optStr(d.phone), optStr(d.fullName ?? d.name), optStr(d.reason),
          toJson(d.snapshot ?? d, "{}"), toIso(d.deletedAt ?? d.deleted_at), optStr(d.restorableUntil ?? d.restorable_until),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    bulk_actions: {
      table: "bulk_actions",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const createdBy = d.createdBy || d.created_by ? e.ensureUser(d.createdBy ?? d.created_by, lid) : null;
        up.bulk_actions([
          d.id, lid, createdBy,
          enumVal(
            d.actionType ?? d.action_type ?? d.type,
            ["import", "export", "tag_add", "tag_remove", "delete", "email_blast", "sms_blast", "workflow_add", "field_update"],
            "import",
            { tags: "tag_add", email: "email_blast", sms: "sms_blast", workflow: "workflow_add" },
          ),
          enumVal(d.status, ["queued", "processing", "completed", "partial", "failed", "cancelled"], "queued", { pending: "queued", running: "processing", done: "completed", canceled: "cancelled" }),
          toInt(d.totalCount ?? d.total_count ?? d.total, 0),
          toInt(d.processedCount ?? d.processed_count ?? d.processed, 0),
          toInt(d.failedCount ?? d.failed_count ?? d.failed, 0),
          optStr(d.startedAt ?? d.started_at), optStr(d.completedAt ?? d.completed_at),
          optStr(d.errorSummary ?? d.error_summary), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    pipelines: {
      table: "pipelines",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.pipelines([
          d.id, lid, str(d.name, "Pipeline"), str(d.description),
          toIntBool(d.showInFunnel ?? d.show_in_funnel, 1),
          toIntBool(d.showInPieChart ?? d.show_in_pie_chart, 1),
          toInt(d.position, 0), toJson(d),
          toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
        syncPipelineStages(lid, d.id, d.stages);
      },
    },
    pipeline_stages: {
      table: "pipeline_stages",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const pid = e.ensurePipeline(d.pipelineId ?? d.pipeline_id ?? `pipe_${lid}_default`, lid);
        up.pipeline_stages([
          d.id, lid, pid, str(d.name, "Stage"), toInt(d.position, 0),
          toIntBool(d.showInFunnel ?? d.show_in_funnel, 1),
          toIntBool(d.showInPieChart ?? d.show_in_pie_chart, 1),
          d.winProbability !== undefined ? toNum(d.winProbability, null) : null,
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    opportunity_lost_reasons: {
      table: "opportunity_lost_reasons",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const name = str(d.name, d.id);
        const clash = resolveUnique("opportunity_lost_reasons", ["location_id", "name"], [lid, name], d.id);
        up.opportunity_lost_reasons([
          clash ?? d.id, lid, name, toInt(d.position, 0),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    opportunities: {
      table: "opportunities",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const pid = e.ensurePipeline(d.pipelineId ?? d.pipeline_id ?? `pipe_${lid}_default`, lid);
        const sid = e.ensurePipelineStage(d.pipelineStageId ?? d.pipeline_stage_id ?? `stg_${pid}_default`, pid, lid);
        const cid = e.ensureContact(d.contactId ?? d.contact_id ?? `cnt_${lid}_default`, lid);
        const assignedTo = d.assignedTo || d.assigned_to ? e.ensureUser(d.assignedTo ?? d.assigned_to, lid) : null;
        const lostReasonId = d.lostReasonId || d.lost_reason_id ? e.ensureLostReason(d.lostReasonId ?? d.lost_reason_id, lid) : null;
        up.opportunities([
          d.id, lid, pid, sid, cid, assignedTo, lostReasonId,
          str(d.name, "Opportunity"),
          enumVal(d.status, ["open", "won", "lost", "abandoned"], "open"),
          toNum(d.monetaryValue ?? d.monetary_value ?? d.value, 0),
          str(d.currency, "USD"), str(d.source, "GoHighLevel"),
          optStr(d.lastStatusChangeAt ?? d.last_status_change_at),
          optStr(d.lastStageChangeAt ?? d.last_stage_change_at),
          optStr(d.closedAt ?? d.closed_at),
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    conversations: {
      table: "conversations",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = e.ensureContact(d.contactId ?? d.contact_id ?? `cnt_${lid}_default`, lid);
        const assignedTo = d.assignedTo || d.assigned_to ? e.ensureUser(d.assignedTo ?? d.assigned_to, lid) : null;
        const allowedTypes = [
          "TYPE_SMS", "TYPE_EMAIL", "TYPE_CALL", "TYPE_WHATSAPP",
          "TYPE_FACEBOOK", "TYPE_INSTAGRAM", "TYPE_LIVE_CHAT",
          "TYPE_WEBCHAT", "TYPE_GMB", "TYPE_CUSTOM", "TYPE_PHONE",
        ];
        up.conversations([
          d.id, lid, cid, assignedTo,
          enumVal(
            d.conversationType ?? d.conversation_type ?? d.type ?? d.lastMessageType,
            allowedTypes,
            "TYPE_SMS",
            { sms: "TYPE_SMS", email: "TYPE_EMAIL", call: "TYPE_CALL", whatsapp: "TYPE_WHATSAPP", fb: "TYPE_FACEBOOK", ig: "TYPE_INSTAGRAM", live_chat: "TYPE_LIVE_CHAT", webchat: "TYPE_WEBCHAT", phone: "TYPE_PHONE" },
            true,
          ),
          enumVal(d.status, ["open", "closed", "snoozed", "archived", "unread", "read", "starred"], "open"),
          toIntBool(d.starred, 0),
          toInt(d.unreadCount ?? d.unread_count, 0),
          str(d.lastMessageBody ?? d.last_message_body),
          str(d.lastMessageType ?? d.last_message_type, "TYPE_SMS"),
          d.lastMessageDirection || d.last_message_direction
            ? enumVal(d.lastMessageDirection ?? d.last_message_direction, ["inbound", "outbound"], null)
            : null,
          d.lastMessageDate || d.last_message_date ? toIso(d.lastMessageDate ?? d.last_message_date) : null,
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    messages: {
      table: "messages",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = e.ensureContact(d.contactId ?? d.contact_id ?? `cnt_${lid}_default`, lid);
        const cvid = e.ensureConversation(d.conversationId ?? d.conversation_id ?? `conv_${lid}_${cid}`, lid, cid);
        const uid = d.userId || d.user_id ? e.ensureUser(d.userId ?? d.user_id, lid) : null;
        const allowedMsgTypes = [
          "TYPE_SMS", "TYPE_EMAIL", "TYPE_CALL", "TYPE_WHATSAPP",
          "TYPE_FACEBOOK", "TYPE_INSTAGRAM", "TYPE_LIVE_CHAT",
          "TYPE_WEBCHAT", "TYPE_GMB", "TYPE_INTERNAL_COMMENT",
          "TYPE_ACTIVITY_CONTACT", "TYPE_ACTIVITY_OPPORTUNITY",
          "TYPE_ACTIVITY_APPOINTMENT", "TYPE_VOICEMAIL",
          "TYPE_CUSTOM_SMS", "TYPE_CUSTOM_EMAIL", "TYPE_REVIEW",
          "TYPE_IG", "TYPE_FB",
        ];
        const allowedStatuses = [
          "pending", "queued", "sent", "delivered", "read", "failed",
          "undelivered", "completed", "no-answer", "busy", "canceled",
          "voicemail", "ringing", "in-progress",
        ];
        up.messages([
          d.id, lid, cvid, cid, uid,
          toInt(d.numericType ?? d.numeric_type ?? (typeof d.type === "number" ? d.type : 2), 2),
          enumVal(
            d.messageType ?? d.message_type ?? (typeof d.type === "string" ? d.type : "TYPE_SMS"),
            allowedMsgTypes,
            "TYPE_SMS",
            { sms: "TYPE_SMS", email: "TYPE_EMAIL", call: "TYPE_CALL", whatsapp: "TYPE_WHATSAPP", fb: "TYPE_FACEBOOK", ig: "TYPE_INSTAGRAM", live_chat: "TYPE_LIVE_CHAT", voicemail: "TYPE_VOICEMAIL" },
            true,
          ),
          enumVal(d.direction, ["inbound", "outbound"], "outbound"),
          enumVal(d.status, allowedStatuses, "delivered", { cancelled: "canceled", "no_answer": "no-answer", "in_progress": "in-progress", success: "delivered" }),
          str(d.contentType ?? d.content_type, "text/plain"),
          optStr(d.subject), optStr(d.emailFrom ?? d.email_from), optStr(d.emailTo ?? d.email_to),
          str(d.body ?? d.message), optStr(d.html ?? d.htmlBody ?? d.html_body),
          d.callDuration !== undefined ? toInt(d.callDuration, null) : null,
          optStr(d.callStatus ?? d.call_status), optStr(d.recordingUrl ?? d.recording_url),
          d.transcript ? toJson(d.transcript) : null,
          toJson(d.attachments, "[]"), toJson(d),
          toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    conv_snippets: {
      table: "conv_snippets",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.conv_snippets([
          d.id, lid, str(d.name, "Snippet"),
          enumVal(d.channelType ?? d.channel_type ?? d.type, ["sms", "email", "whatsapp", "chat", "all"], "sms"),
          optStr(d.subject), str(d.body), optStr(d.folderName ?? d.folder_name),
          toJson(d.attachments, "[]"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    conv_trigger_links: {
      table: "conv_trigger_links",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.conv_trigger_links([
          d.id, lid, str(d.name, "Trigger Link"), str(d.redirectUrl ?? d.redirect_url ?? d.redirectTo ?? "https://example.test"),
          optStr(d.shortCode ?? d.short_code), toInt(d.clickCount ?? d.click_count ?? d.clicks, 0),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    conv_manual_actions: {
      table: "conv_manual_actions",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = e.ensureContact(d.contactId ?? d.contact_id ?? `cnt_${lid}_default`, lid);
        const assignedTo = d.assignedTo || d.assigned_to ? e.ensureUser(d.assignedTo ?? d.assigned_to, lid) : null;
        up.conv_manual_actions([
          d.id, lid, cid, assignedTo,
          enumVal(d.actionType ?? d.action_type ?? d.type, ["sms", "call", "email", "voicemail", "manual"], "manual"),
          enumVal(d.status, ["pending", "in_progress", "completed", "skipped", "failed"], "pending"),
          str(d.title), str(d.body), optStr(d.dueAt ?? d.due_at), optStr(d.completedAt ?? d.completed_at),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    conv_chat_widgets: {
      table: "conv_chat_widgets",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.conv_chat_widgets([
          d.id, lid, str(d.name, "Chat Widget"),
          enumVal(d.chatType ?? d.chat_type ?? d.type, ["sms", "live_chat", "email", "whatsapp", "all_in_one"], "sms"),
          enumVal(d.status, ["active", "inactive", "draft"], "active"),
          str(d.primaryColor ?? d.primary_color, "#188bf6"),
          str(d.greetingMessage ?? d.greeting_message),
          toJson(d.domains, "[]"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    phone_number_pools: {
      table: "phone_number_pools",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.phone_number_pools([
          d.id, lid, str(d.name, "Number Pool"),
          enumVal(d.poolType ?? d.pool_type ?? d.type, ["website_call_tracking", "campaign_pool", "outbound_pool"], "website_call_tracking"),
          optStr(d.swapTarget ?? d.swap_target), optStr(d.forwardingNumber ?? d.forwarding_number),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    phone_numbers: {
      table: "phone_numbers",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const poolId = d.poolId || d.pool_id ? e.ensurePhonePool(d.poolId ?? d.pool_id, lid) : null;
        const assignedUid = d.assignedUserId || d.assigned_user_id ? e.ensureUser(d.assignedUserId ?? d.assigned_user_id, lid) : null;
        const phoneNum = str(d.phoneNumber ?? d.phone_number ?? d.number, `+1555${hashId("", d.id).slice(-7)}`);
        const clash = resolveUnique("phone_numbers", ["phone_number"], [phoneNum], d.id);
        up.phone_numbers([
          clash ?? d.id, lid, poolId, assignedUid, phoneNum,
          str(d.friendlyName ?? d.friendly_name ?? d.name),
          enumVal(d.provider, ["leadconnector", "twilio", "telnyx", "custom"], "leadconnector"),
          enumVal(d.numberType ?? d.number_type ?? d.type, ["local", "toll_free", "mobile", "national"], "local", { "toll-free": "toll_free", tollfree: "toll_free" }),
          str(d.countryCode ?? d.country_code, "US"), optStr(d.forwardingNumber ?? d.forwarding_number),
          toIntBool(d.voiceEnabled ?? d.voice_enabled, 1),
          toIntBool(d.smsEnabled ?? d.sms_enabled, 1),
          toIntBool(d.mmsEnabled ?? d.mms_enabled, 1),
          toIntBool(d.isDefault ?? d.is_default, 0),
          enumVal(d.status, ["active", "pending", "released", "suspended"], "active"),
          toNum(d.monthlyCost ?? d.monthly_cost, 0),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    phone_a2p_status: {
      table: "phone_a2p_status",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = d.companyId || d.company_id ? e.ensureCompany(d.companyId ?? d.company_id) : null;
        const allowed = ["unregistered", "pending", "in_review", "approved", "failed", "suspended"];
        up.phone_a2p_status([
          d.id, cid, lid, optStr(d.brandSid ?? d.brand_sid), optStr(d.campaignSid ?? d.campaign_sid),
          enumVal(d.brandStatus ?? d.brand_status, allowed, "pending"),
          enumVal(d.campaignStatus ?? d.campaign_status, allowed, "pending"),
          d.trustScore !== undefined ? toInt(d.trustScore, null) : null,
          optStr(d.useCase ?? d.use_case), optStr(d.rejectionReason ?? d.rejection_reason),
          optStr(d.submittedAt ?? d.submitted_at), optStr(d.approvedAt ?? d.approved_at),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    calendar_groups: {
      table: "calendar_groups",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.calendar_groups([
          d.id, lid, str(d.name, "Calendar Group"), str(d.description), optStr(d.slug),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    calendars: {
      table: "calendars",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const gid = d.groupId || d.group_id ? e.ensureCalendarGroup(d.groupId ?? d.group_id, lid) : null;
        up.calendars([
          d.id, lid, gid, str(d.name, "Calendar"), str(d.description), optStr(d.slug),
          optStr(d.widgetSlug ?? d.widget_slug),
          enumVal(d.calendarType ?? d.calendar_type, ["round_robin", "event", "collective", "class_booking", "personal", "service_booking"], "round_robin"),
          optStr(d.eventType ?? d.event_type), str(d.timezone, "UTC"),
          toInt(d.slotDuration ?? d.slot_duration, 30),
          enumVal(d.slotDurationUnit ?? d.slot_duration_unit, ["mins", "hours"], "mins"),
          toInt(d.slotInterval ?? d.slot_interval, 30),
          enumVal(d.slotIntervalUnit ?? d.slot_interval_unit, ["mins", "hours"], "mins"),
          toInt(d.bufferBefore ?? d.buffers?.before, 0),
          toInt(d.bufferAfter ?? d.buffers?.after, 0),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d.openHours ?? d.open_hours, "[]"),
          toJson(d.teamMembers ?? d.team_members, "[]"),
          toJson(d.availability, "{}"),
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    calendar_schedules: {
      table: "calendar_schedules",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const calId = d.calendarId || d.calendar_id ? e.ensureCalendar(d.calendarId ?? d.calendar_id, lid) : null;
        const uid = d.userId || d.user_id ? e.ensureUser(d.userId ?? d.user_id, lid) : null;
        up.calendar_schedules([
          d.id, lid, calId, uid, str(d.name, "Schedule"), str(d.timezone, "UTC"),
          toIntBool(d.isDefault ?? d.is_default, 0), toJson(d.rules, "[]"),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    calendar_services: {
      table: "calendar_services",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const calId = d.calendarId || d.calendar_id ? e.ensureCalendar(d.calendarId ?? d.calendar_id, lid) : null;
        up.calendar_services([
          d.id, lid, calId, str(d.name, "Service"), str(d.description),
          toInt(d.durationMinutes ?? d.duration_minutes ?? d.duration, 30),
          toNum(d.price, 0), str(d.currency, "USD"),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    calendar_resources: {
      table: "calendar_resources",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const calId = d.calendarId || d.calendar_id ? e.ensureCalendar(d.calendarId ?? d.calendar_id, lid) : null;
        up.calendar_resources([
          d.id, lid, calId,
          enumVal(d.resourceType ?? d.resource_type ?? d.type, ["room", "equipment", "vehicle", "staff", "other"], "room"),
          str(d.name, "Resource"), toInt(d.capacity, 1), toInt(d.quantity, 1),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    appointments: {
      table: "appointments",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const calId = e.ensureCalendar(d.calendarId ?? d.calendar_id ?? `cal_${lid}_default`, lid);
        const cid = e.ensureContact(d.contactId ?? d.contact_id ?? `cnt_${lid}_default`, lid);
        const assignedUid = d.assignedUserId || d.assigned_user_id ? e.ensureUser(d.assignedUserId ?? d.assigned_user_id, lid) : null;
        const serviceId = d.serviceId || d.service_id ? e.ensureCalendarService(d.serviceId ?? d.service_id, lid) : null;
        const resourceId = d.resourceId || d.resource_id ? e.ensureCalendarResource(d.resourceId ?? d.resource_id, lid) : null;
        const startTime = toIso(d.startTime ?? d.start_time);
        const endTime = toIso(d.endTime ?? d.end_time, startTime);
        up.appointments([
          d.id, lid, calId, cid, assignedUid, serviceId, resourceId,
          str(d.title, "Appointment"),
          enumVal(
            d.appointmentStatus ?? d.appointment_status ?? d.status,
            ["new", "confirmed", "cancelled", "showed", "noshow", "invalid", "pending", "rescheduled"],
            "confirmed",
            { canceled: "cancelled", no_show: "noshow", "no-show": "noshow", completed: "showed" },
          ),
          startTime, endTime, optStr(d.timezone), str(d.address),
          optStr(d.meetingLocationType ?? d.meeting_location_type),
          toIntBool(d.toNotify ?? d.to_notify, 0),
          toJson(d), toIso(d.dateAdded ?? d.createdAt), toIso(d.dateUpdated ?? d.updatedAt),
        ]);
      },
    },
    appointment_notes: {
      table: "appointment_notes",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const aid = e.ensureAppointment(d.appointmentId ?? d.appointment_id ?? `appt_${lid}_default`, lid);
        const uid = d.userId || d.user_id ? e.ensureUser(d.userId ?? d.user_id, lid) : null;
        up.appointment_notes([d.id, lid, aid, uid, str(d.body), toJson(d), toIso(d.createdAt), toIso(d.updatedAt)]);
      },
    },
    calendar_block_slots: {
      table: "calendar_block_slots",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const calId = d.calendarId || d.calendar_id ? e.ensureCalendar(d.calendarId ?? d.calendar_id, lid) : null;
        const uid = d.userId || d.user_id ? e.ensureUser(d.userId ?? d.user_id, lid) : null;
        const start = toIso(d.startTime ?? d.start_time);
        up.calendar_block_slots([
          d.id, lid, calId, uid, str(d.title, "Blocked"), start,
          toIso(d.endTime ?? d.end_time, start), toIntBool(d.isRecurring ?? d.is_recurring, 0),
          optStr(d.rrule), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    meeting_rooms: {
      table: "meeting_rooms",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const calId = d.calendarId || d.calendar_id ? e.ensureCalendar(d.calendarId ?? d.calendar_id, lid) : null;
        const hostId = d.hostUserId || d.host_user_id ? e.ensureUser(d.hostUserId ?? d.host_user_id, lid) : null;
        up.meeting_rooms([
          d.id, lid, calId, hostId, str(d.name, "Meeting Room"), optStr(d.slug), optStr(d.joinUrl ?? d.join_url),
          enumVal(d.provider, ["native", "zoom", "google_meet", "teams", "custom"], "native"),
          toInt(d.maxParticipants ?? d.max_participants, 50),
          toIntBool(d.recordingEnabled ?? d.recording_enabled, 0),
          enumVal(d.status, ["active", "inactive", "archived"], "active"),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    meeting_sessions: {
      table: "meeting_sessions",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const roomId = e.ensureMeetingRoom(d.roomId ?? d.room_id ?? `room_${lid}_default`, lid);
        const apptId = d.appointmentId || d.appointment_id ? e.ensureAppointment(d.appointmentId ?? d.appointment_id, lid) : null;
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        up.meeting_sessions([
          d.id, lid, roomId, apptId, cid,
          enumVal(d.status, ["scheduled", "live", "ended", "cancelled"], "scheduled", { canceled: "cancelled", active: "live" }),
          optStr(d.startedAt ?? d.started_at), optStr(d.endedAt ?? d.ended_at),
          toInt(d.durationSeconds ?? d.duration_seconds, 0),
          toInt(d.participantCount ?? d.participant_count, 0),
          optStr(d.recordingUrl ?? d.recording_url), optStr(d.transcriptUrl ?? d.transcript_url),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    workflow_folders: {
      table: "workflow_folders",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const parentId = d.parentFolderId || d.parent_folder_id ? e.ensureWorkflowFolder(d.parentFolderId ?? d.parent_folder_id, lid) : null;
        up.workflow_folders([d.id, lid, parentId, str(d.name, "Folder"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt)]);
      },
    },
    workflows: {
      table: "workflows",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const folderId = d.folderId || d.folder_id ? e.ensureWorkflowFolder(d.folderId ?? d.folder_id, lid) : null;
        up.workflows([
          d.id, lid, folderId, str(d.name, "Workflow"), str(d.description),
          enumVal(d.status, ["draft", "published", "paused", "archived"], "draft", { active: "published" }),
          toInt(d.version, 1),
          toInt(d.totalEnrolled ?? d.stats?.totalEnrolled, 0),
          toInt(d.activeEnrolled ?? d.stats?.activeEnrolled, 0),
          toInt(d.completedCount ?? d.stats?.completed, 0),
          toJson(d.triggers, "[]"), toJson(d.nodes, "[]"), toJson(d.edges, "[]"),
          toJson(d.settings, "{}"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    workflow_enrollments: {
      table: "workflow_enrollments",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const wid = e.ensureWorkflow(d.workflowId ?? d.workflow_id ?? `wf_${lid}_default`, lid);
        const cid = e.ensureContact(d.contactId ?? d.contact_id ?? `cnt_${lid}_default`, lid);
        up.workflow_enrollments([
          d.id, lid, wid, cid,
          enumVal(d.status, ["active", "waiting", "completed", "removed", "failed", "paused"], "active"),
          optStr(d.currentNodeId ?? d.current_node_id),
          toIso(d.enrolledAt ?? d.enrolled_at ?? d.createdAt),
          optStr(d.completedAt ?? d.completed_at), optStr(d.nextRunAt ?? d.next_run_at),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    workflow_execution_logs: {
      table: "workflow_execution_logs",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const wid = e.ensureWorkflow(d.workflowId ?? d.workflow_id ?? `wf_${lid}_default`, lid);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        const enrollId = d.enrollmentId || d.enrollment_id ? e.ensureWorkflowEnrollment(d.enrollmentId ?? d.enrollment_id, wid, cid, lid) : null;
        up.workflow_execution_logs([
          d.id, lid, wid, enrollId, cid, optStr(d.nodeId ?? d.node_id), optStr(d.actionType ?? d.action_type),
          enumVal(d.status, ["pending", "executed", "skipped", "waiting", "failed"], "executed", { success: "executed", completed: "executed" }),
          str(d.message), toInt(d.durationMs ?? d.duration_ms, 0),
          toIso(d.executedAt ?? d.executed_at ?? d.createdAt),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    automation_campaigns: {
      table: "automation_campaigns",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const folderId = d.folderId || d.folder_id ? e.ensureWorkflowFolder(d.folderId ?? d.folder_id, lid) : null;
        up.automation_campaigns([
          d.id, lid, folderId, str(d.name, "Campaign"),
          enumVal(d.status, ["draft", "published", "paused", "archived"], "draft", { active: "published" }),
          toIntBool(d.allowMultiple ?? d.allow_multiple, 0),
          toJson(d.steps, "[]"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    product_collections: {
      table: "product_collections",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.product_collections([
          d.id, lid, str(d.name, "Collection"), optStr(d.slug), str(d.description),
          optStr(d.imageUrl ?? d.image_url), toIntBool(d.isVisible ?? d.is_visible, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    products: {
      table: "products",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const collectionId = d.collectionId || d.collection_id ? e.ensureProductCollection(d.collectionId ?? d.collection_id, lid) : null;
        up.products([
          d.id, lid, collectionId, str(d.name, "Product"), str(d.description),
          enumVal(d.productType ?? d.product_type ?? d.type, ["SERVICE", "DIGITAL", "PHYSICAL", "MEMBERSHIP", "COURSE", "ADDON"], "SERVICE", {}, true),
          toNum(d.price, 0), str(d.currency, "USD"),
          enumVal(d.billingPeriod ?? d.billing_period, ["one_time", "daily", "weekly", "monthly", "quarterly", "yearly", "custom"], "one_time", { "one-time": "one_time", onetime: "one_time", annual: "yearly" }),
          toIntBool(d.availableInStore ?? d.available_in_store, 1),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          optStr(d.imageUrl ?? d.image_url), optStr(d.sku),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    product_prices: {
      table: "product_prices",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const pid = e.ensureProduct(d.productId ?? d.product_id ?? `prod_${lid}_default`, lid);
        up.product_prices([
          d.id, lid, pid, str(d.name, "Default Price"), toNum(d.amount ?? d.price, 0),
          d.compareAtAmount !== undefined ? toNum(d.compareAtAmount, null) : null,
          str(d.currency, "USD"),
          enumVal(d.priceType ?? d.price_type ?? d.type, ["one_time", "recurring"], "one_time"),
          d.billingInterval || d.billing_interval
            ? enumVal(d.billingInterval ?? d.billing_interval, ["day", "week", "month", "year"], "month", { monthly: "month", yearly: "year", weekly: "week", daily: "day" })
            : null,
          toInt(d.intervalCount ?? d.interval_count, 1),
          toInt(d.trialDays ?? d.trial_days, 0),
          toNum(d.setupFee ?? d.setup_fee, 0),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    invoices: {
      table: "invoices",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        const oid = d.opportunityId || d.opportunity_id ? e.ensureOpportunity(d.opportunityId ?? d.opportunity_id, lid) : null;
        let invNum = str(d.invoiceNumber ?? d.invoice_number, d.id);
        if (resolveUnique("invoices", ["location_id", "invoice_number"], [lid, invNum], d.id)) {
          invNum = `${invNum}-${d.id}`;
        }
        up.invoices([
          d.id, lid, cid, oid, invNum, str(d.name, invNum),
          enumVal(d.status, ["draft", "sent", "due", "paid", "partially_paid", "overdue", "void", "cancelled"], "draft", { canceled: "cancelled", pending: "due" }),
          str(d.currency, "USD"),
          toNum(d.subtotal ?? d.total, 0), toNum(d.discountAmount ?? d.discount_amount, 0),
          toNum(d.taxAmount ?? d.tax_amount, 0), toNum(d.total, 0),
          toNum(d.amountPaid ?? d.amount_paid, 0), toNum(d.amountDue ?? d.amount_due, 0),
          str(d.contactName ?? d.contact_name), str(d.contactEmail ?? d.contact_email),
          optStr(d.issueDate ?? d.issue_date), optStr(d.dueDate ?? d.due_date), optStr(d.paidAt ?? d.paid_at),
          str(d.notes), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
        syncInvoiceItems(lid, d.id, d.items);
      },
    },
    invoice_items: {
      table: "invoice_items",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const invId = e.ensureInvoice(d.invoiceId ?? d.invoice_id ?? `inv_${lid}_default`, lid);
        const productId = d.productId || d.product_id ? e.ensureProduct(d.productId ?? d.product_id, lid) : null;
        const priceId = d.priceId || d.price_id ? e.ensureProductPrice(d.priceId ?? d.price_id, productId, lid) : null;
        up.invoice_items([
          d.id, lid, invId, productId, priceId, str(d.name, "Item"), str(d.description),
          toNum(d.quantity ?? d.qty, 1), toNum(d.unitAmount ?? d.unit_amount ?? d.amount, 0),
          toNum(d.discountAmount ?? d.discount_amount, 0), toNum(d.taxRate ?? d.tax_rate, 0),
          toNum(d.totalAmount ?? d.total_amount ?? d.total, 0), toInt(d.position, 0),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    invoice_estimates: {
      table: "invoice_estimates",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        const convInv = d.convertedInvoiceId || d.converted_invoice_id ? e.ensureInvoice(d.convertedInvoiceId ?? d.converted_invoice_id, lid) : null;
        let estNum = str(d.estimateNumber ?? d.estimate_number, d.id);
        if (resolveUnique("invoice_estimates", ["location_id", "estimate_number"], [lid, estNum], d.id)) {
          estNum = `${estNum}-${d.id}`;
        }
        up.invoice_estimates([
          d.id, lid, cid, convInv, estNum, str(d.name, estNum),
          enumVal(d.status, ["draft", "sent", "viewed", "accepted", "declined", "invoiced", "expired"], "draft"),
          str(d.currency, "USD"), toNum(d.total, 0), optStr(d.issueDate ?? d.issue_date),
          optStr(d.expiryDate ?? d.expiry_date), toJson(d.items, "[]"),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    invoice_schedules: {
      table: "invoice_schedules",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        const tplInv = d.templateInvoiceId || d.template_invoice_id ? e.ensureInvoice(d.templateInvoiceId ?? d.template_invoice_id, lid) : null;
        up.invoice_schedules([
          d.id, lid, cid, tplInv, str(d.name, "Invoice Schedule"),
          enumVal(d.status, ["draft", "active", "paused", "completed", "cancelled"], "active", { canceled: "cancelled" }),
          enumVal(d.frequency, ["daily", "weekly", "biweekly", "monthly", "quarterly", "yearly"], "monthly"),
          str(d.currency, "USD"), toNum(d.total, 0), optStr(d.nextRunAt ?? d.next_run_at),
          optStr(d.lastRunAt ?? d.last_run_at), toIntBool(d.autoSend ?? d.auto_send, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    payment_links: {
      table: "payment_links",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const pid = d.productId || d.product_id ? e.ensureProduct(d.productId ?? d.product_id, lid) : null;
        const priceId = d.priceId || d.price_id ? e.ensureProductPrice(d.priceId ?? d.price_id, pid, lid) : null;
        up.payment_links([
          d.id, lid, pid, priceId, str(d.name, "Payment Link"), optStr(d.slug), optStr(d.url),
          toNum(d.amount, 0), str(d.currency, "USD"), toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    payment_coupons: {
      table: "payment_coupons",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        let code = str(d.code, d.id);
        if (resolveUnique("payment_coupons", ["location_id", "code"], [lid, code], d.id)) code = `${code}-${d.id}`;
        up.payment_coupons([
          d.id, lid, str(d.name, code), code,
          enumVal(d.discountType ?? d.discount_type, ["percentage", "fixed"], "percentage"),
          toNum(d.discountValue ?? d.discount_value ?? d.value, 0),
          str(d.currency, "USD"), d.usageLimit !== undefined ? toInt(d.usageLimit, null) : null,
          toInt(d.usageCount ?? d.usage_count, 0),
          enumVal(d.status, ["active", "scheduled", "expired", "archived"], "active"),
          optStr(d.startsAt ?? d.starts_at), optStr(d.expiresAt ?? d.expires_at),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    payment_gift_cards: {
      table: "payment_gift_cards",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        let code = str(d.code, d.id);
        if (resolveUnique("payment_gift_cards", ["location_id", "code"], [lid, code], d.id)) code = `${code}-${d.id}`;
        up.payment_gift_cards([
          d.id, lid, cid, code, str(d.currency, "USD"),
          toNum(d.initialBalance ?? d.initial_balance ?? d.amount, 0),
          toNum(d.remainingBalance ?? d.remaining_balance ?? d.balance, 0),
          enumVal(d.status, ["active", "redeemed", "expired", "disabled"], "active"),
          optStr(d.expiresAt ?? d.expires_at), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    payment_orders: {
      table: "payment_orders",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        const invId = d.invoiceId || d.invoice_id ? e.ensureInvoice(d.invoiceId ?? d.invoice_id, lid) : null;
        const couponId = d.couponId || d.coupon_id ? e.ensureCoupon(d.couponId ?? d.coupon_id, lid) : null;
        const linkId = d.paymentLinkId || d.payment_link_id ? e.ensurePaymentLink(d.paymentLinkId ?? d.payment_link_id, lid) : null;
        up.payment_orders([
          d.id, lid, cid, invId, couponId, linkId, optStr(d.orderNumber ?? d.order_number),
          enumVal(d.status, ["pending", "processing", "completed", "partially_refunded", "refunded", "failed", "cancelled"], "completed", { canceled: "cancelled", paid: "completed", succeeded: "completed" }),
          enumVal(d.fulfillmentStatus ?? d.fulfillment_status, ["unfulfilled", "partial", "fulfilled", "returned"], "unfulfilled"),
          str(d.currency, "USD"), toNum(d.subtotal ?? d.amount, 0), toNum(d.discountAmount ?? d.discount_amount, 0),
          toNum(d.taxAmount ?? d.tax_amount, 0), toNum(d.totalAmount ?? d.total_amount ?? d.amount, 0),
          optStr(d.sourceType ?? d.source_type), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    payment_subscriptions: {
      table: "payment_subscriptions",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        const pid = d.productId || d.product_id ? e.ensureProduct(d.productId ?? d.product_id, lid) : null;
        const priceId = d.priceId || d.price_id ? e.ensureProductPrice(d.priceId ?? d.price_id, pid, lid) : null;
        up.payment_subscriptions([
          d.id, lid, cid, pid, priceId,
          enumVal(d.provider, ["stripe", "paypal", "authorize_net", "square", "manual", "custom"], "stripe"),
          optStr(d.providerSubscriptionId ?? d.provider_subscription_id),
          enumVal(d.status, ["trialing", "active", "past_due", "paused", "cancelled", "unpaid", "expired"], "active", { canceled: "cancelled" }),
          str(d.currency, "USD"), toNum(d.amount, 0),
          enumVal(d.billingInterval ?? d.billing_interval ?? d.interval, ["day", "week", "month", "year"], "month", { monthly: "month", yearly: "year", weekly: "week", daily: "day" }),
          optStr(d.currentPeriodStart ?? d.current_period_start), optStr(d.currentPeriodEnd ?? d.current_period_end),
          optStr(d.canceledAt ?? d.canceled_at), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    payment_transactions: {
      table: "payment_transactions",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        const orderId = d.orderId || d.order_id ? e.ensurePaymentOrder(d.orderId ?? d.order_id, lid) : null;
        const invId = d.invoiceId || d.invoice_id ? e.ensureInvoice(d.invoiceId ?? d.invoice_id, lid) : null;
        const subId = d.subscriptionId || d.subscription_id ? e.ensurePaymentSub(d.subscriptionId ?? d.subscription_id, lid) : null;
        up.payment_transactions([
          d.id, lid, cid, orderId, invId, subId,
          enumVal(d.provider, ["stripe", "paypal", "authorize_net", "square", "manual", "custom"], "stripe"),
          optStr(d.chargeId ?? d.charge_id),
          enumVal(d.paymentMethod ?? d.payment_method, ["card", "ach", "bank_transfer", "cash", "check", "gift_card", "other"], "card"),
          enumVal(d.status, ["pending", "succeeded", "failed", "refunded", "partially_refunded", "disputed", "voided"], "succeeded", { completed: "succeeded", paid: "succeeded", success: "succeeded" }),
          str(d.currency, "USD"), toNum(d.amount, 0), toNum(d.refundedAmount ?? d.refunded_amount, 0),
          toNum(d.feeAmount ?? d.fee_amount, 0), optStr(d.chargedAt ?? d.charged_at),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    proposals_documents: {
      table: "proposals_documents",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        const oid = d.opportunityId || d.opportunity_id ? e.ensureOpportunity(d.opportunityId ?? d.opportunity_id, lid) : null;
        const createdBy = d.createdBy || d.created_by ? e.ensureUser(d.createdBy ?? d.created_by, lid) : null;
        up.proposals_documents([
          d.id, lid, cid, oid, createdBy, str(d.name, "Document"),
          enumVal(d.docType ?? d.doc_type ?? d.type, ["proposal", "contract", "estimate", "nda", "sow", "template"], "proposal"),
          enumVal(d.status, ["draft", "sent", "viewed", "waiting_signature", "completed", "declined", "expired", "void"], "draft", { signed: "completed" }),
          toNum(d.totalValue ?? d.total_value ?? d.total, 0), str(d.currency, "USD"),
          optStr(d.sentAt ?? d.sent_at), optStr(d.signedAt ?? d.signed_at),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    domains: {
      table: "domains",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        let dom = str(d.domain ?? d.name, `${d.id}.example.test`);
        if (resolveUnique("domains", ["location_id", "domain"], [lid, dom], d.id)) dom = `${d.id}.${dom}`;
        up.domains([
          d.id, lid, dom,
          enumVal(d.sslStatus ?? d.ssl_status, ["pending", "provisioning", "active", "failed", "expired"], "active"),
          enumVal(d.dnsStatus ?? d.dns_status, ["pending", "verified", "misconfigured", "removed"], "verified"),
          toIntBool(d.isPrimary ?? d.is_primary, 0),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    funnels: {
      table: "funnels",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const domainId = d.domainId || d.domain_id ? e.ensureDomain(d.domainId ?? d.domain_id, lid) : null;
        up.funnels([
          d.id, lid, domainId, str(d.name, "Funnel"),
          enumVal(d.funnelType ?? d.funnel_type ?? d.type, ["funnel", "website", "store", "webinar"], "funnel"),
          enumVal(d.status, ["draft", "published", "archived"], "published", { active: "published" }),
          optStr(d.domainName ?? d.domain_name ?? d.domain), optStr(d.faviconUrl ?? d.favicon_url),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
        syncFunnelPages(lid, d.id, d.steps ?? d.pages);
      },
    },
    funnel_pages: {
      table: "funnel_pages",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const fid = e.ensureFunnel(d.funnelId ?? d.funnel_id ?? `fn_${lid}_default`, lid);
        up.funnel_pages([
          d.id, lid, fid, str(d.name, "Page"), str(d.pathUrl ?? d.path_url ?? d.url, "/"),
          toInt(d.stepPosition ?? d.step_position ?? d.position, 0),
          enumVal(d.pageType ?? d.page_type ?? d.type, ["optin", "sales", "vsl", "booking", "checkout", "upsell", "downsell", "thank_you", "page"], "page"),
          toInt(d.viewsCount ?? d.views_count ?? d.views, 0),
          toInt(d.optinsCount ?? d.optins_count ?? d.optins, 0),
          toIntBool(d.isPublished ?? d.is_published, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    forms: {
      table: "forms",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.forms([
          d.id, lid, str(d.name, "Form"), str(d.submitButtonText ?? d.submit_button_text, "Submit"),
          toInt(d.submissionsCount ?? d.submissions_count, 0),
          toJson(d.fields, "[]"), toJson(d.settings, "{}"),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    form_submissions: {
      table: "form_submissions",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const fid = e.ensureForm(d.formId ?? d.form_id ?? `form_${lid}_default`, lid);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        up.form_submissions([
          d.id, lid, fid, cid, str(d.name), str(d.email ?? d.others?.email), str(d.phone ?? d.others?.phone),
          toJson(d.others, "{}"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    surveys: {
      table: "surveys",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.surveys([
          d.id, lid, str(d.name, "Survey"), toInt(d.submissionsCount ?? d.submissions_count, 0),
          toJson(d.slides ?? d.fields, "[]"), toJson(d.settings, "{}"),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    survey_submissions: {
      table: "survey_submissions",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const sid = e.ensureSurvey(d.surveyId ?? d.survey_id ?? `survey_${lid}_default`, lid);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        up.survey_submissions([
          d.id, lid, sid, cid, str(d.name), str(d.email ?? d.others?.email), str(d.phone ?? d.others?.phone),
          toJson(d.others, "{}"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    blogs: {
      table: "blogs",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const domainId = d.domainId || d.domain_id ? e.ensureDomain(d.domainId ?? d.domain_id, lid) : null;
        up.blogs([
          d.id, lid, domainId, str(d.name, "Blog"), optStr(d.slug), str(d.description),
          enumVal(d.status, ["draft", "active", "archived"], "active", { published: "active" }),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    blog_posts: {
      table: "blog_posts",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const bid = e.ensureBlog(d.blogId ?? d.blog_id ?? `blog_${lid}_default`, lid);
        const authorId = d.authorId || d.author_id ? e.ensureUser(d.authorId ?? d.author_id, lid) : null;
        let slug = str(d.slug, slugify(d.title ?? d.id));
        if (resolveUnique("blog_posts", ["blog_id", "slug"], [bid, slug], d.id)) slug = `${slug}-${d.id}`;
        up.blog_posts([
          d.id, lid, bid, authorId, str(d.title, "Post"), slug, str(d.excerpt), str(d.contentHtml ?? d.content_html ?? d.content),
          enumVal(d.status, ["draft", "scheduled", "published", "archived"], "draft"),
          optStr(d.publishedAt ?? d.published_at), optStr(d.scheduledAt ?? d.scheduled_at),
          toJson(d.tags, "[]"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    url_redirects: {
      table: "url_redirects",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const domainId = d.domainId || d.domain_id ? e.ensureDomain(d.domainId ?? d.domain_id, lid) : null;
        const code = [301, 302, 307, 308].includes(toInt(d.httpStatus ?? d.http_status, 301)) ? toInt(d.httpStatus ?? d.http_status, 301) : 301;
        up.url_redirects([
          d.id, lid, domainId, str(d.domainName ?? d.domain_name ?? d.domain), str(d.path, "/"),
          str(d.target, "/"), enumVal(d.redirectAction ?? d.redirect_action ?? d.action, ["url", "funnel", "website", "all"], "url"),
          code, toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    chat_widget_configs: {
      table: "chat_widget_configs",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.chat_widget_configs([
          d.id, lid, str(d.name, "Chat Widget"),
          enumVal(d.widgetType ?? d.widget_type ?? d.type, ["sms", "live_chat", "email", "whatsapp", "voice_ai"], "sms"),
          str(d.primaryColor ?? d.primary_color, "#188bf6"),
          str(d.bubbleHeading ?? d.bubble_heading), str(d.bubbleMessage ?? d.bubble_message),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d.settings, "{}"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    email_templates: {
      table: "email_templates",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const parentId = d.parentFolderId || d.parent_folder_id ? e.ensureEmailTemplate(d.parentFolderId ?? d.parent_folder_id, lid) : null;
        up.email_templates([
          d.id, lid, parentId,
          enumVal(d.itemType ?? d.item_type ?? d.type, ["folder", "template"], "template"),
          str(d.name, "Template"),
          enumVal(d.editorType ?? d.editor_type, ["html", "builder", "plain_text", "code"], "html"),
          str(d.subjectLine ?? d.subject_line ?? d.subject), str(d.previewText ?? d.preview_text),
          str(d.fromName ?? d.from_name), str(d.fromEmail ?? d.from_email),
          str(d.editorContent ?? d.editor_content ?? d.html),
          toIntBool(d.archived, 0), toIntBool(d.deleted, 0),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    email_campaigns: {
      table: "email_campaigns",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const tplId = d.templateId || d.template_id ? e.ensureEmailTemplate(d.templateId ?? d.template_id, lid) : null;
        up.email_campaigns([
          d.id, lid, tplId, str(d.name, "Email Campaign"), str(d.subject),
          str(d.fromName ?? d.from_name), str(d.fromEmail ?? d.from_email),
          enumVal(d.status, ["draft", "scheduled", "sending", "sent", "paused", "cancelled", "failed"], "draft", { canceled: "cancelled" }),
          toInt(d.recipientsCount ?? d.recipients_count ?? d.recipients, 0),
          toNum(d.openRate ?? d.open_rate, 0), toNum(d.clickRate ?? d.click_rate, 0),
          toNum(d.bounceRate ?? d.bounce_rate, 0), optStr(d.scheduledAt ?? d.scheduled_at),
          optStr(d.sentAt ?? d.sent_at), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    social_posts: {
      table: "social_posts",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const createdBy = d.createdBy || d.created_by ? e.ensureUser(d.createdBy ?? d.created_by, lid) : null;
        const allowedPlatforms = ["Instagram", "Facebook", "LinkedIn", "X", "Twitter", "TikTok", "YouTube", "Google", "Pinterest", "Threads"];
        up.social_posts([
          d.id, lid, createdBy,
          enumVal(d.platform, allowedPlatforms, "Instagram"),
          enumVal(d.status, ["draft", "scheduled", "publishing", "published", "failed", "in_review", "rejected", "archived"], "draft"),
          str(d.content), toJson(d.mediaUrls ?? d.media_urls, "[]"),
          optStr(d.scheduledAt ?? d.scheduled_at), optStr(d.publishedAt ?? d.published_at),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    brand_boards: {
      table: "brand_boards",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.brand_boards([
          d.id, lid, str(d.name, "Brand Kit"), toIntBool(d.isDefault ?? d.is_default, 0),
          toJson(d.logos, "[]"), toJson(d.colors, "[]"), toJson(d.fonts, "[]"),
          toJson(d.voice, "{}"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    countdown_timers: {
      table: "countdown_timers",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.countdown_timers([
          d.id, lid, str(d.name, "Timer"),
          enumVal(d.timerType ?? d.timer_type ?? d.type, ["fixed", "recurring", "evergreen"], "fixed"),
          enumVal(d.status, ["active", "paused", "expired", "archived"], "active"),
          optStr(d.endsAt ?? d.ends_at),
          d.durationSeconds !== undefined ? toInt(d.durationSeconds, null) : null,
          optStr(d.redirectUrl ?? d.redirect_url), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    qr_codes: {
      table: "qr_codes",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.qr_codes([
          d.id, lid, str(d.name, "QR Code"),
          enumVal(d.qrType ?? d.qr_type ?? d.type, ["url", "vcard", "sms", "email", "phone", "wifi", "review", "payment"], "url"),
          str(d.targetValue ?? d.target_value ?? d.url), toInt(d.scanCount ?? d.scan_count ?? d.scans, 0),
          toJson(d.style, "{}"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    knowledge_bases: {
      table: "knowledge_bases",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.knowledge_bases([
          d.id, lid, str(d.name, "Knowledge Base"), str(d.description),
          enumVal(d.status, ["active", "training", "failed", "archived"], "active"),
          toInt(d.sourceCount ?? d.source_count, 0), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    kb_sources: {
      table: "kb_sources",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const kbId = e.ensureKnowledgeBase(d.knowledgeBaseId ?? d.knowledge_base_id ?? d.kbId ?? `kb_${lid}_default`, lid);
        up.kb_sources([
          d.id, lid, kbId,
          enumVal(d.sourceType ?? d.source_type ?? d.type, ["url", "sitemap", "file", "text", "notion", "google_doc"], "url"),
          str(d.title ?? d.name), optStr(d.sourceUrl ?? d.source_url ?? d.url), optStr(d.contentText ?? d.content_text ?? d.content),
          enumVal(d.syncStatus ?? d.sync_status ?? d.status, ["pending", "crawling", "training", "trained", "failed"], "trained"),
          optStr(d.lastSyncedAt ?? d.last_synced_at), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    kb_faqs: {
      table: "kb_faqs",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const kbId = e.ensureKnowledgeBase(d.knowledgeBaseId ?? d.knowledge_base_id ?? d.kbId ?? `kb_${lid}_default`, lid);
        up.kb_faqs([
          d.id, lid, kbId, str(d.question), str(d.answer),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    ai_agents: {
      table: "ai_agents",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const kbId = d.knowledgeBaseId || d.knowledge_base_id ? e.ensureKnowledgeBase(d.knowledgeBaseId ?? d.knowledge_base_id, lid) : null;
        up.ai_agents([
          d.id, lid, kbId,
          enumVal(d.kind ?? d.type, ["voice_ai", "conversation_ai", "agent_studio", "workflow_ai", "content_ai", "reviews_ai"], "agent_studio"),
          str(d.name, "AI Agent"),
          enumVal(d.status, ["active", "inactive", "draft", "autopilot", "suggestive", "off", "paused"], "active"),
          optStr(d.model), optStr(d.voice), optStr(d.phoneNumber ?? d.phone_number),
          str(d.systemPrompt ?? d.system_prompt ?? d.prompt),
          toInt(d.callsHandled ?? d.calls_handled, 0),
          toInt(d.conversationsHandled ?? d.conversations_handled, 0),
          toInt(d.bookingsMade ?? d.bookings_made, 0),
          toInt(d.runsCount ?? d.runs_count, 0),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    conv_ai_agents: {
      table: "conv_ai_agents",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const aiAgentId = d.aiAgentId || d.ai_agent_id ? e.ensureAiAgent(d.aiAgentId ?? d.ai_agent_id, lid) : null;
        const kbId = d.knowledgeBaseId || d.knowledge_base_id ? e.ensureKnowledgeBase(d.knowledgeBaseId ?? d.knowledge_base_id, lid) : null;
        up.conv_ai_agents([
          d.id, lid, aiAgentId, kbId, str(d.name, "Conversation AI"),
          enumVal(d.mode, ["off", "suggestive", "autopilot"], "autopilot"),
          toJson(d.channels, "[]"), str(d.businessName ?? d.business_name),
          toInt(d.maxMessages ?? d.max_messages, 10), toInt(d.sleepMinutes ?? d.sleep_minutes, 0),
          toIntBool(d.isPrimary ?? d.is_primary, 0), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    voice_ai_call_logs: {
      table: "voice_ai_call_logs",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const aiAgentId = d.aiAgentId || d.ai_agent_id ? e.ensureAiAgent(d.aiAgentId ?? d.ai_agent_id, lid) : null;
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        const mid = d.messageId || d.message_id ? e.ensureMessage(d.messageId ?? d.message_id, lid, null, cid) : null;
        up.voice_ai_call_logs([
          d.id, lid, aiAgentId, cid, mid,
          enumVal(d.direction, ["inbound", "outbound"], "inbound"),
          enumVal(d.callStatus ?? d.call_status ?? d.status, ["initiated", "ringing", "in-progress", "completed", "no-answer", "busy", "failed", "voicemail"], "completed"),
          toInt(d.durationSeconds ?? d.duration_seconds ?? d.duration, 0),
          d.sentiment ? enumVal(d.sentiment, ["positive", "neutral", "negative"], null) : null,
          str(d.summary), optStr(d.transcriptText ?? d.transcript_text ?? d.transcript),
          optStr(d.recordingUrl ?? d.recording_url), toIntBool(d.bookedAppointment ?? d.booked_appointment, 0),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    certificate_templates: {
      table: "certificate_templates",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        up.certificate_templates([
          d.id, lid, str(d.name, "Certificate"),
          enumVal(d.templateType ?? d.template_type ?? d.type, ["course_completion", "badge", "achievement", "custom"], "course_completion"),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d.design, "{}"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    courses: {
      table: "courses",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const certId = d.certificateTemplateId || d.certificate_template_id ? e.ensureCertTemplate(d.certificateTemplateId ?? d.certificate_template_id, lid) : null;
        up.courses([
          d.id, lid, certId, str(d.title ?? d.name, "Course"), optStr(d.slug), str(d.description),
          enumVal(d.status, ["draft", "published", "archived"], "published", { active: "published" }),
          toInt(d.learnersCount ?? d.learners_count, 0), toInt(d.modulesCount ?? d.modules_count, 0),
          toInt(d.lessonsCount ?? d.lessons_count, 0), toNum(d.price, 0),
          str(d.currency, "USD"), optStr(d.thumbnailUrl ?? d.thumbnail_url),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    course_lessons: {
      table: "course_lessons",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const courseId = e.ensureCourse(d.courseId ?? d.course_id ?? `crs_${lid}_default`, lid);
        up.course_lessons([
          d.id, lid, courseId, str(d.moduleName ?? d.module_name, "Module 1"), str(d.title ?? d.name, "Lesson"),
          enumVal(d.lessonType ?? d.lesson_type ?? d.type, ["video", "text", "audio", "quiz", "assignment", "download"], "video"),
          toInt(d.position, 0), toInt(d.durationSeconds ?? d.duration_seconds, 0),
          optStr(d.contentUrl ?? d.content_url), str(d.bodyHtml ?? d.body_html),
          toIntBool(d.isPublished ?? d.is_published, 1), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    course_offers: {
      table: "course_offers",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const courseId = e.ensureCourse(d.courseId ?? d.course_id ?? `crs_${lid}_default`, lid);
        up.course_offers([
          d.id, lid, courseId, str(d.title ?? d.name, "Offer"), toNum(d.price, 0), str(d.currency, "USD"),
          enumVal(d.offerType ?? d.offer_type ?? d.type, ["free", "one_time", "recurring", "payment_plan"], "one_time"),
          enumVal(d.status, ["draft", "published", "archived"], "published", { active: "published" }),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    course_enrollments: {
      table: "course_enrollments",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const courseId = e.ensureCourse(d.courseId ?? d.course_id ?? `crs_${lid}_default`, lid);
        const offerId = d.offerId || d.offer_id ? e.ensureCourseOffer(d.offerId ?? d.offer_id, courseId, lid) : null;
        const cid = e.ensureContact(d.contactId ?? d.contact_id ?? `cnt_${lid}_default`, lid);
        const clash = resolveUnique("course_enrollments", ["course_id", "contact_id"], [courseId, cid], d.id);
        up.course_enrollments([
          clash ?? d.id, lid, courseId, offerId, cid,
          enumVal(d.status, ["active", "completed", "paused", "revoked", "expired"], "active"),
          toNum(d.progressPercent ?? d.progress_percent ?? d.progress, 0),
          toIso(d.enrolledAt ?? d.enrolled_at ?? d.createdAt), optStr(d.completedAt ?? d.completed_at),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    community_groups: {
      table: "community_groups",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const ownerId = d.ownerUserId || d.owner_user_id ? e.ensureUser(d.ownerUserId ?? d.owner_user_id, lid) : null;
        up.community_groups([
          d.id, lid, ownerId, str(d.name, "Group"), optStr(d.slug), str(d.description),
          enumVal(d.visibility, ["public", "private", "secret"], "private"),
          toInt(d.memberCount ?? d.member_count, 0),
          enumVal(d.status, ["active", "archived"], "active"),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    community_posts: {
      table: "community_posts",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const gid = e.ensureCommunityGroup(d.groupId ?? d.group_id ?? `grp_${lid}_default`, lid);
        const authorCid = d.authorContactId || d.author_contact_id ? e.ensureContact(d.authorContactId ?? d.author_contact_id, lid) : null;
        const authorUid = d.authorUserId || d.author_user_id ? e.ensureUser(d.authorUserId ?? d.author_user_id, lid) : null;
        up.community_posts([
          d.id, lid, gid, authorCid, authorUid, str(d.title), str(d.body ?? d.content),
          str(d.channelName ?? d.channel_name, "General"),
          toInt(d.likesCount ?? d.likes_count, 0), toInt(d.commentsCount ?? d.comments_count, 0),
          toIntBool(d.isPinned ?? d.is_pinned, 0),
          enumVal(d.status, ["draft", "published", "flagged", "removed"], "published"),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    reviews: {
      table: "reviews",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = d.contactId || d.contact_id ? e.ensureContact(d.contactId ?? d.contact_id, lid) : null;
        const rating = Math.min(5, Math.max(1, toInt(d.rating, 5)));
        up.reviews([
          d.id, lid, cid,
          enumVal(d.source, ["Google", "Facebook", "Yelp", "Trustpilot", "Direct", "Other"], "Google"),
          str(d.authorName ?? d.author_name), rating,
          str(d.reviewText ?? d.review_text ?? d.text),
          optStr(d.replyText ?? d.reply_text ?? d.reply), optStr(d.repliedAt ?? d.replied_at),
          enumVal(d.status, ["pending_reply", "replied", "flagged", "hidden", "resolved"], "pending_reply"),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    review_requests: {
      table: "review_requests",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const cid = e.ensureContact(d.contactId ?? d.contact_id ?? `cnt_${lid}_default`, lid);
        const rid = d.reviewId || d.review_id ? e.ensureReview(d.reviewId ?? d.review_id, lid) : null;
        up.review_requests([
          d.id, lid, cid, rid,
          enumVal(d.channel, ["sms", "email", "whatsapp"], "sms"),
          enumVal(d.status, ["queued", "sent", "delivered", "clicked", "completed", "failed"], "sent"),
          optStr(d.sentAt ?? d.sent_at), optStr(d.clickedAt ?? d.clicked_at),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    reputation_listings: {
      table: "reputation_listings",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const dir = str(d.directory ?? d.name, d.id);
        const clash = resolveUnique("reputation_listings", ["location_id", "directory"], [lid, dir], d.id);
        up.reputation_listings([
          clash ?? d.id, lid, dir, optStr(d.listingUrl ?? d.listing_url ?? d.url),
          enumVal(d.syncStatus ?? d.sync_status ?? d.status, ["pending", "syncing", "synced", "mismatch", "disconnected", "error"], "synced"),
          toNum(d.napScore ?? d.nap_score, 100), optStr(d.lastCheckedAt ?? d.last_checked_at),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    media_files: {
      table: "media_files",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const folderId = d.folderId || d.folder_id ? e.ensureMediaFile(d.folderId ?? d.folder_id, lid) : null;
        const uploadedBy = d.uploadedBy || d.uploaded_by ? e.ensureUser(d.uploadedBy ?? d.uploaded_by, lid) : null;
        up.media_files([
          d.id, lid, folderId, uploadedBy, str(d.name, d.id),
          enumVal(d.mediaType ?? d.media_type ?? d.type, ["file", "folder"], "file"),
          optStr(d.mimeType ?? d.mime_type), toInt(d.sizeBytes ?? d.size_bytes ?? d.size, 0),
          optStr(d.url), optStr(d.altText ?? d.alt_text),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    marketplace_apps: {
      table: "marketplace_apps",
      upsert: (d) => {
        const cid = d.companyId || d.company_id ? e.ensureCompany(d.companyId ?? d.company_id) : null;
        let slug = optStr(d.slug);
        if (slug && resolveUnique("marketplace_apps", ["slug"], [slug], d.id)) slug = `${slug}-${d.id}`;
        up.marketplace_apps([
          d.id, cid, str(d.name, d.id), slug, optStr(d.clientId ?? d.client_id),
          str(d.category, "integration"), str(d.description),
          enumVal(d.distributionType ?? d.distribution_type, ["public", "agency", "sub_account", "private"], "agency"),
          enumVal(d.status, ["draft", "in_review", "active", "suspended", "deprecated"], "active"),
          toJson(d.scopes, "[]"), toJson(d.redirectUris ?? d.redirect_uris, "[]"),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    marketplace_installations: {
      table: "marketplace_installations",
      upsert: (d) => {
        const appId = e.ensureMarketplaceApp(d.appId ?? d.app_id ?? "app_default");
        const cid = d.companyId || d.company_id ? e.ensureCompany(d.companyId ?? d.company_id) : null;
        const lid = d.locationId || d.location_id ? e.ensureLocation(d.locationId ?? d.location_id, cid) : null;
        const installedBy = d.installedBy || d.installed_by ? e.ensureUser(d.installedBy ?? d.installed_by, lid, cid) : null;
        up.marketplace_installations([
          d.id, appId, cid, lid, installedBy,
          enumVal(d.status, ["installed", "paused", "uninstalled", "revoked"], "installed", { active: "installed" }),
          toJson(d.grantedScopes ?? d.granted_scopes ?? d.scopes, "[]"),
          toIso(d.installedAt ?? d.installed_at ?? d.createdAt), optStr(d.uninstalledAt ?? d.uninstalled_at),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    webhooks: {
      table: "webhooks",
      upsert: (d) => {
        const cid = d.companyId || d.company_id ? e.ensureCompany(d.companyId ?? d.company_id) : null;
        const lid = d.locationId || d.location_id ? e.ensureLocation(d.locationId ?? d.location_id, cid) : null;
        const appId = d.appId || d.app_id ? e.ensureMarketplaceApp(d.appId ?? d.app_id) : null;
        up.webhooks([
          d.id, cid, lid, appId, str(d.targetUrl ?? d.target_url ?? d.url, "https://example.test/webhook"),
          toJson(d.events, "[]"), optStr(d.signingSecret ?? d.signing_secret ?? d.secret),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    webhook_deliveries: {
      table: "webhook_deliveries",
      upsert: (d) => {
        const whId = e.ensureWebhook(d.webhookId ?? d.webhook_id ?? "wh_default");
        const lid = d.locationId || d.location_id ? e.ensureLocation(d.locationId ?? d.location_id) : null;
        up.webhook_deliveries([
          d.id, whId, lid, str(d.eventType ?? d.event_type ?? d.event, "event"), optStr(d.eventId ?? d.event_id),
          toInt(d.attemptNumber ?? d.attempt_number ?? d.attempt, 1),
          d.httpStatus !== undefined ? toInt(d.httpStatus, null) : null,
          enumVal(d.status, ["pending", "delivered", "retrying", "failed", "dead_letter"], "pending", { success: "delivered" }),
          toInt(d.durationMs ?? d.duration_ms, 0), optStr(d.errorMessage ?? d.error_message),
          toJson(d.requestBody ?? d.request_body, "{}"), optStr(d.responseBody ?? d.response_body),
          optStr(d.deliveredAt ?? d.delivered_at), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    saas_plans: {
      table: "saas_plans",
      upsert: (d) => {
        const cid = e.ensureCompany(d.companyId ?? d.company_id ?? DEFAULT_COMPANY_ID);
        up.saas_plans([
          d.id, cid, str(d.name, "Plan"),
          toNum(d.monthlyPrice ?? d.monthly_price ?? d.price, 0),
          toNum(d.yearlyPrice ?? d.yearly_price, 0),
          str(d.currency, "USD"), toInt(d.subAccountsLimit ?? d.sub_accounts_limit ?? d.subAccounts, 1),
          toNum(d.smsMarkup ?? d.sms_markup, 1.0), toNum(d.emailMarkup ?? d.email_markup, 1.0),
          toIntBool(d.aiEnabled ?? d.ai_enabled, 0),
          toIntBool(d.isActive ?? d.is_active ?? d.active, 1),
          toJson(d.features, "{}"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    snapshots: {
      table: "snapshots",
      upsert: (d) => {
        const cid = e.ensureCompany(d.companyId ?? d.company_id ?? DEFAULT_COMPANY_ID);
        const srcLid = d.sourceLocationId || d.source_location_id ? e.ensureLocation(d.sourceLocationId ?? d.source_location_id, cid) : null;
        up.snapshots([
          d.id, cid, srcLid, str(d.name, "Snapshot"),
          enumVal(d.snapshotType ?? d.snapshot_type ?? d.type, ["own", "imported", "shared", "marketplace"], "own"),
          toInt(d.workflowsCount ?? d.workflows_count, 0),
          toInt(d.funnelsCount ?? d.funnels_count, 0),
          toInt(d.calendarsCount ?? d.calendars_count, 0),
          toInt(d.formsCount ?? d.forms_count, 0),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    snapshot_deployments: {
      table: "snapshot_deployments",
      upsert: (d) => {
        const cid = e.ensureCompany(d.companyId ?? d.company_id ?? DEFAULT_COMPANY_ID);
        const snapId = e.ensureSnapshot(d.snapshotId ?? d.snapshot_id ?? "snap_default", cid);
        const targetLid = e.ensureLocation(d.targetLocationId ?? d.target_location_id ?? d.locationId ?? d.location_id, cid);
        const deployedBy = d.deployedBy || d.deployed_by ? e.ensureUser(d.deployedBy ?? d.deployed_by, targetLid, cid) : null;
        up.snapshot_deployments([
          d.id, snapId, cid, targetLid, deployedBy,
          enumVal(d.status, ["queued", "in_progress", "completed", "partial", "failed"], "queued", { deployed: "completed", success: "completed" }),
          enumVal(d.conflictPolicy ?? d.conflict_policy, ["skip", "overwrite", "duplicate"], "skip"),
          optStr(d.startedAt ?? d.started_at), optStr(d.completedAt ?? d.completed_at),
          toJson(d.summary, "{}"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    wallet_transactions: {
      table: "wallet_transactions",
      upsert: (d) => {
        const cid = e.ensureCompany(d.companyId ?? d.company_id ?? DEFAULT_COMPANY_ID);
        const lid = d.locationId || d.location_id ? e.ensureLocation(d.locationId ?? d.location_id, cid) : null;
        const createdBy = d.createdBy || d.created_by ? e.ensureUser(d.createdBy ?? d.created_by, lid, cid) : null;
        up.wallet_transactions([
          d.id, cid, lid, createdBy,
          enumVal(
            d.txType ?? d.tx_type ?? d.type,
            ["topup", "sms_charge", "email_charge", "call_charge", "ai_charge", "phone_rental", "refund", "adjustment", "rebilling_credit"],
            "adjustment",
            { top_up: "topup", rebilling: "rebilling_credit", charge: "sms_charge", sms: "sms_charge", email: "email_charge", call: "call_charge", ai: "ai_charge" },
          ),
          toNum(d.amount, 0), str(d.currency, "USD"),
          d.balanceAfter !== undefined ? toNum(d.balanceAfter, null) : null,
          str(d.description),
          enumVal(d.status, ["pending", "posted", "reversed", "failed"], "posted", { completed: "posted", succeeded: "posted" }),
          optStr(d.referenceId ?? d.reference_id ?? d.reference),
          toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    reporting_dashboards: {
      table: "reporting_dashboards",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const createdBy = d.createdBy || d.created_by ? e.ensureUser(d.createdBy ?? d.created_by, lid) : null;
        up.reporting_dashboards([
          d.id, lid, createdBy, str(d.name, "Dashboard"), str(d.description),
          toIntBool(d.isDefault ?? d.is_default, 0),
          enumVal(d.visibility ?? d.permissions?.visibility, ["private", "location", "company"], "location", { all: "location" }),
          toJson(d.widgets, "[]"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    reporting_reports: {
      table: "reporting_reports",
      upsert: (d) => {
        const lid = e.ensureLocation(d.locationId ?? d.location_id);
        const dashId = d.dashboardId || d.dashboard_id ? e.ensureDashboard(d.dashboardId ?? d.dashboard_id, lid) : null;
        const createdBy = d.createdBy || d.created_by ? e.ensureUser(d.createdBy ?? d.created_by, lid) : null;
        up.reporting_reports([
          d.id, lid, dashId, createdBy, str(d.name, "Report"),
          enumVal(
            d.reportType ?? d.report_type ?? d.type,
            ["attribution", "call_reporting", "appointment", "pipeline", "revenue", "ad_spend", "agent_performance", "custom"],
            "custom",
            { calls: "call_reporting", opportunities: "pipeline" },
          ),
          optStr(d.scheduleCron ?? d.schedule_cron ?? d.schedule),
          optStr(d.lastRunAt ?? d.last_run_at),
          toJson(d.config, "{}"), toJson(d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
    catalog_resources: {
      table: "catalog_resources",
      upsert: (d) => {
        const cid = d.companyId || d.company_id ? e.ensureCompany(d.companyId ?? d.company_id) : null;
        const lid = e.ensureLocation(d.locationId ?? d.location_id, cid);
        up.catalog_resources([
          d.id, cid, lid, str(d.resourceType ?? d.resource_type, "generic"),
          optStr(d.externalId ?? d.external_id), str(d.name), str(d.status, "active"),
          toJson(d.payload ?? d), toIso(d.createdAt), toIso(d.updatedAt),
        ]);
      },
    },
  };

  // Aliases matching direct SQL table names
  handlers.contact_notes = handlers.notes;
  handlers.contact_tasks = handlers.tasks;

  return { handlers, syncPrincipal };
}

function getRelationalTablesToClear(db) {
  const rows = db
    .prepare(`
      SELECT name, sql
      FROM sqlite_master
      WHERE type = 'table'
        AND name NOT LIKE 'sqlite_%'
        AND name NOT LIKE 'doc_%'
        AND name NOT IN ('kv', 'schema_migrations', 'request_logs')
        AND name NOT LIKE 'contacts_fts%'
      ORDER BY name ASC
    `)
    .all();

  const tables = rows.filter((r) => !/^CREATE VIRTUAL TABLE/i.test(r.sql || "")).map((r) => r.name);
  const tableSet = new Set(tables);

  // Topological sort: children (tables with FK references) before parents.
  const deps = new Map();
  for (const t of tables) {
    const fks = db.prepare(`PRAGMA foreign_key_list(${quoteIdent(t)})`).all();
    const parents = fks.map((fk) => fk.table).filter((p) => p !== t && tableSet.has(p));
    deps.set(t, new Set(parents));
  }

  const ordered = [];
  const remaining = new Set(tables);
  while (remaining.size > 0) {
    // Pick tables that no remaining table references (i.e. leaves).
    const referenced = new Set();
    for (const t of remaining) {
      for (const p of deps.get(t)) {
        if (remaining.has(p)) referenced.add(p);
      }
    }
    const leaves = [...remaining].filter((t) => !referenced.has(t));
    if (leaves.length === 0) {
      // Break any rare cycle by draining remaining
      ordered.push(...remaining);
      break;
    }
    for (const l of leaves) {
      ordered.push(l);
      remaining.delete(l);
    }
  }
  return ordered;
}

function clearRelationalTables(db) {
  for (const [table, col] of SELF_REF_NULLABLES) {
    const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
    if (exists) db.exec(`UPDATE ${quoteIdent(table)} SET ${quoteIdent(col)} = NULL`);
  }
  const tables = getRelationalTablesToClear(db);
  for (const table of tables) {
    db.exec(`DELETE FROM ${quoteIdent(table)}`);
  }
}

function wrapCollection(sim, col, syncers) {
  if (col._sqlBridgeWrapped) return col;
  const handler = syncers.handlers[col.name];
  if (!handler) {
    col._sqlBridgeWrapped = true;
    return col;
  }

  const origInsert = col.insert.bind(col);
  const origPut = col.put.bind(col);
  const origPatch = col.patch.bind(col);
  const origRemove = col.remove.bind(col);
  const origClear = col.clear.bind(col);

  const safeSync = (doc, op) => {
    if (!doc) return doc;
    handler.upsert(doc);
    runRelationalSideEffects(sim, col.name, op, doc);
    return doc;
  };

  col.insert = function (doc, now) {
    const full = origInsert(doc, now);
    return safeSync(full, "insert");
  };

  col.put = function (doc, now) {
    const existed = doc?.id !== undefined && doc?.id !== null ? col.has(doc.id) : false;
    const full = origPut(doc, now);
    return safeSync(full, existed ? "put" : "insert");
  };

  col.patch = function (id, partial, now) {
    const next = origPatch(id, partial, now);
    if (next) return safeSync(next, "patch");
    return next;
  };

  col.remove = function (id) {
    const removed = origRemove(id);
    if (removed) {
      if (handler.remove) handler.remove(id);
      else if (handler.table) {
        sim.store.db.prepare(`DELETE FROM ${handler.table} WHERE id = ?`).run(String(id));
      }
    }
    return removed;
  };

  col.clear = function () {
    const ids = col.all().map((d) => d.id);
    origClear();
    if (handler.clear) {
      handler.clear();
    } else if (handler.table) {
      for (const id of ids) {
        sim.store.db.prepare(`DELETE FROM ${handler.table} WHERE id = ?`).run(String(id));
      }
    }
  };

  col._sqlBridgeWrapped = true;
  return col;
}

const BACKFILL_ORDER = [
  "principals",
  "companies",
  "locations",
  "location_meta",
  "users",
  "location_users",
  "businesses",
  "tags",
  "custom_fields",
  "custom_values",
  "custom_objects",
  "associations",
  "scoring_profiles",
  "contacts",
  "contact_tags",
  "contact_custom_field_values",
  "contact_notes",
  "notes",
  "contact_tasks",
  "tasks",
  "contact_followers",
  "smart_lists",
  "custom_object_records",
  "association_relations",
  "deleted_contacts",
  "bulk_actions",
  "pipelines",
  "pipeline_stages",
  "opportunity_lost_reasons",
  "opportunities",
  "conversations",
  "messages",
  "conv_snippets",
  "conv_trigger_links",
  "conv_manual_actions",
  "conv_chat_widgets",
  "phone_number_pools",
  "phone_numbers",
  "phone_a2p_status",
  "calendar_groups",
  "calendars",
  "calendar_schedules",
  "calendar_services",
  "calendar_resources",
  "appointments",
  "appointment_notes",
  "calendar_block_slots",
  "meeting_rooms",
  "meeting_sessions",
  "workflow_folders",
  "workflows",
  "workflow_enrollments",
  "workflow_execution_logs",
  "automation_campaigns",
  "product_collections",
  "products",
  "product_prices",
  "invoices",
  "invoice_items",
  "invoice_estimates",
  "invoice_schedules",
  "payment_links",
  "payment_coupons",
  "payment_gift_cards",
  "payment_orders",
  "payment_subscriptions",
  "payment_transactions",
  "proposals_documents",
  "domains",
  "funnels",
  "funnel_pages",
  "forms",
  "form_submissions",
  "surveys",
  "survey_submissions",
  "blogs",
  "blog_posts",
  "url_redirects",
  "chat_widget_configs",
  "email_templates",
  "email_campaigns",
  "social_posts",
  "brand_boards",
  "countdown_timers",
  "qr_codes",
  "knowledge_bases",
  "kb_sources",
  "kb_faqs",
  "ai_agents",
  "conv_ai_agents",
  "voice_ai_call_logs",
  "certificate_templates",
  "courses",
  "course_lessons",
  "course_offers",
  "course_enrollments",
  "community_groups",
  "community_posts",
  "reviews",
  "review_requests",
  "reputation_listings",
  "media_files",
  "marketplace_apps",
  "marketplace_installations",
  "webhooks",
  "webhook_deliveries",
  "saas_plans",
  "snapshots",
  "snapshot_deployments",
  "wallet_transactions",
  "reporting_dashboards",
  "reporting_reports",
  "catalog_resources",
];

export function backfillFromStore(sim, { onlyCollections = null } = {}) {
  const db = sim.store.db;
  db.exec("PRAGMA foreign_keys = ON;");
  const syncers = sim._sqlSyncers ?? createSyncers(db);
  const existing = new Set(sim.store.tables());
  const allow = onlyCollections ? new Set(onlyCollections) : null;

  const stats = {};
  for (const name of BACKFILL_ORDER) {
    if (!existing.has(name)) continue;
    if (allow && !allow.has(name)) continue;
    const handler = syncers.handlers[name];
    if (!handler) continue;
    const docs = sim.store.collection(name).all();
    for (const doc of docs) {
      handler.upsert(doc);
    }
    if (docs.length > 0) stats[name] = docs.length;
  }
  return stats;
}

export function installSqlBridge(sim) {
  if (sim._sqlBridgeInstalled) return sim._sqlSyncers;

  const db = sim.store.db;
  db.exec("PRAGMA foreign_keys = ON;");

  const syncers = createSyncers(db);
  sim._sqlSyncers = syncers;

  // Wrap store.collection() so every future collection is synced atomically
  const origCollection = sim.store.collection.bind(sim.store);
  sim.store.collection = function (name) {
    const col = origCollection(name);
    return wrapCollection(sim, col, syncers);
  };

  // Wrap collections already instantiated before installSqlBridge (e.g. auth.principals)
  if (sim.store._collections instanceof Map) {
    for (const col of sim.store._collections.values()) {
      wrapCollection(sim, col, syncers);
    }
  }

  // Wrap auth.createPrincipal (also ensures sync even if called directly)
  const origCreatePrincipal = sim.auth.createPrincipal.bind(sim.auth);
  sim.auth.createPrincipal = function (input) {
    const principal = origCreatePrincipal(input);
    syncers.syncPrincipal(principal);
    return principal;
  };

  // Wrap store.reset() to keep relational tables clean with 0 FK violations
  const origReset = sim.store.reset.bind(sim.store);
  sim.store.reset = function (opts = {}) {
    const keep = Array.isArray(opts?.keep) ? opts.keep : [];
    const res = origReset(opts);
    db.exec("PRAGMA foreign_keys = ON;");
    clearRelationalTables(db);
    if (keep.length > 0) {
      backfillFromStore(sim, { onlyCollections: keep });
    }
    return res;
  };

  sim._sqlBridgeInstalled = true;
  return syncers;
}
