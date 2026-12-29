import { harvestCrm } from "./crm.mjs";
import { harvestComms } from "./comms.mjs";
import { harvestAutomationSites } from "./automation-sites.mjs";
import { harvestCommerceAgency } from "./commerce-agency.mjs";

export { harvestCrm, harvestComms, harvestAutomationSites, harvestCommerceAgency };

const DOMAIN_RUNNERS = [
  { name: "crm", fn: harvestCrm },
  { name: "comms", fn: harvestComms },
  { name: "automation-sites", fn: harvestAutomationSites },
  { name: "commerce-agency", fn: harvestCommerceAgency },
];


function adaptClientForHarvesters(client) {
  if (!client || client.__adaptedForHarvesters) return client;
  const unwrap = (r) => {
    if (r && typeof r === "object" && "ok" in r && "status" in r && ("data" in r || "buffer" in r)) {
      if (!r.ok) {
        const err = new Error(`HTTP ${r.status}`);
        err.status = r.status;
        err.statusCode = r.status;
        err.data = r.data;
        throw err;
      }
      return r.data;
    }
    return r;
  };
  return {
    ...client,
    __adaptedForHarvesters: true,
    async get(p, o) { return unwrap(await client.get(p, o)); },
    async post(p, b, o) {
      const fn = client.post || client.postSearch;
      return unwrap(await fn.call(client, p, b, o));
    },
    async postSearch(p, b, o) {
      const fn = client.postSearch || client.post;
      return unwrap(await fn.call(client, p, b, o));
    },
  };
}

export async function runAllHarvesters(rawCtx = {}) {
  const ctx = { ...rawCtx, client: adaptClientForHarvesters(rawCtx.client) };
  const startedAt = Date.now();
  const domains = {};
  const collections = {};
  const forbiddenEndpoints = [];
  const errors = [];
  let totalRecords = 0;
  let totalMediaQueued = 0;

  for (const { name, fn } of DOMAIN_RUNNERS) {
    const domainStart = Date.now();
    try {
      const result = await fn(ctx);
      const durationMs = Date.now() - domainStart;
      const counts = result?.counts || {};
      const mediaQueued = result?.mediaQueued || 0;
      const domainForbidden = (result?.forbiddenEndpoints || []).map((f) => ({
        domain: name,
        ...f,
      }));
      const domainErrors = (result?.errors || []).map((e) => ({
        domain: name,
        ...e,
      }));

      let domainRecords = 0;
      for (const [col, n] of Object.entries(counts)) {
        collections[col] = (collections[col] || 0) + n;
        domainRecords += n;
      }

      totalRecords += domainRecords;
      totalMediaQueued += mediaQueued;
      forbiddenEndpoints.push(...domainForbidden);
      errors.push(...domainErrors);

      domains[name] = {
        counts,
        records: domainRecords,
        mediaQueued,
        forbiddenEndpoints: domainForbidden,
        errors: domainErrors,
        durationMs,
      };
    } catch (err) {
      const durationMs = Date.now() - domainStart;
      const entry = {
        domain: name,
        taskKey: `${name}:fatal`,
        status: err?.status ?? err?.statusCode ?? null,
        message: err?.message || String(err),
      };
      errors.push(entry);
      domains[name] = {
        counts: {},
        records: 0,
        mediaQueued: 0,
        forbiddenEndpoints: [],
        errors: [entry],
        durationMs,
      };
    }
  }

  return {
    domains,
    totals: {
      records: totalRecords,
      mediaQueued: totalMediaQueued,
      collections,
      forbiddenCount: forbiddenEndpoints.length,
      errorCount: errors.length,
      durationMs: Date.now() - startedAt,
    },
    forbiddenEndpoints,
    errors,
  };
}
