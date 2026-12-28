import { createHash, randomUUID } from "node:crypto";
import { required } from "./sale.js";

const CHANNEL_FIELDS = ["offerId", "recordId", "sku", "externalId"];

function parse(text, name) {
  try {
    return JSON.parse(text);
  } catch {
    throw Error("Invalid " + name + " JSON");
  }
}

function linked(link) {
  return (
    typeof link?.offerId === "string" &&
    /^\d+$/.test(link.offerId) &&
    typeof link.recordId === "string" &&
    /^[a-f0-9]{24}$/.test(link.recordId) &&
    typeof link.sku === "string" &&
    link.sku.trim()
  );
}

export function stockLinks(settings) {
  if (!settings.CMSSY_STOCK_LINKS) return [];
  required(
    settings.CMSSY_ALLOW_WRITES === "on" && settings.CMSSY_WORKSPACE,
    "Stock sync requires a workspace and enabled writes",
  );
  const links = parse(settings.CMSSY_STOCK_LINKS, "CMSSY_STOCK_LINKS");
  required(Array.isArray(links), "Expected an array of stock links");
  for (const link of links)
    required(linked(link) && !("externalId" in link), "Invalid stock link");
  for (const field of ["offerId", "recordId", "sku"])
    required(
      new Set(links.map((l) => l[field])).size === links.length,
      "Duplicate stock link",
    );
  return links;
}

export function validateChannelLinks(links) {
  required(Array.isArray(links), "Expected an array of channel links");
  const offers = new Set(),
    records = new Map(),
    skus = new Map(),
    markers = new Map();
  for (const link of links) {
    required(
      linked(link) &&
        link.sku === link.sku.normalize("NFC").trim() &&
        Object.keys(link).every((key) => CHANNEL_FIELDS.includes(key)),
      "Invalid channel link",
    );
    const { offerId, recordId, sku, externalId } = link;
    const marked = externalId !== undefined;
    required(
      !marked ||
        (typeof externalId === "string" &&
          externalId.trim() &&
          externalId !== sku),
      "Invalid channel link",
    );
    required(!offers.has(offerId), "Duplicate channel offer");
    required(
      (records.get(recordId) ?? sku) === sku &&
        (skus.get(sku) ?? recordId) === recordId &&
        (!marked || (markers.get(externalId) ?? recordId) === recordId),
      "Conflicting channel link",
    );
    offers.add(offerId);
    records.set(recordId, sku);
    skus.set(sku, recordId);
    if (marked) markers.set(externalId, recordId);
  }
  for (const marker of markers.keys())
    required(!skus.has(marker), "Ambiguous channel link");
  return links;
}

export function channelLinks(settings) {
  if (!settings.CMSSY_CHANNEL_LINKS) return null;
  required(
    !settings.CMSSY_STOCK_LINKS,
    "Channel links cannot be combined with legacy stock links",
  );
  const namespace = settings.CMSSY_CHANNEL_NAMESPACE;
  required(
    typeof namespace === "string" &&
      namespace.trim() &&
      namespace === namespace.normalize("NFC").trim(),
    "Channel links require CMSSY_CHANNEL_NAMESPACE",
  );
  return {
    namespace,
    links: validateChannelLinks(
      parse(settings.CMSSY_CHANNEL_LINKS, "CMSSY_CHANNEL_LINKS"),
    ),
  };
}

// Read each checkout page once per batch. A moving or incomplete snapshot cannot authorize a write.
async function history(api, targets) {
  const seen = new Set(),
    byOffer = new Map();
  let total;
  do {
    const page = await api(
      "/order/checkout-forms?limit=100&offset=" + seen.size,
    );
    total ??= page.totalCount;
    if (
      !Number.isSafeInteger(total) ||
      total < 0 ||
      total !== page.totalCount ||
      !Array.isArray(page.checkoutForms) ||
      page.count !== page.checkoutForms.length ||
      (!page.count && seen.size < total)
    )
      return null;
    for (const f of page.checkoutForms) {
      if (!f.id || seen.has(f.id)) return null;
      seen.add(f.id);
      if (f.status === "CANCELLED") continue;
      if (!f.lineItems?.length) return null;
      for (const offerId of new Set(f.lineItems.map((l) => l.offer?.id))) {
        if (!offerId) return null;
        if (!targets.has(offerId)) continue;
        if (!byOffer.has(offerId)) byOffer.set(offerId, []);
        byOffer.get(offerId).push({
          id: f.id,
          status: f.status,
          lineItems: f.lineItems
            .filter((l) => l.offer.id === offerId)
            .map(({ id, quantity, offer }) => ({
              id,
              quantity,
              sku: offer.external?.id,
            })),
        });
      }
    }
  } while (seen.size < total);
  return seen.size === total ? byOffer : null;
}
async function settled(ctx, link) {
  const { api, cms, account } = ctx;
  ctx.forms ??= history(api, ctx.targets);
  const forms = (await ctx.forms)?.get(link.offerId);
  if (!forms?.length) return false;
  let mapped = false;
  for (const f of forms) {
    const lines = f.lineItems;
    if (f.status !== "READY_FOR_PROCESSING") return false;
    if (!ctx.receipts.has(f.id))
      ctx.receipts.set(f.id, await cms.result(account, f.id));
    const receipt = ctx.receipts.get(f.id);
    if (
      !receipt?.orderId ||
      receipt.blocked ||
      receipt.status !== "IMPORTED" ||
      receipt.account !== account ||
      receipt.saleId !== f.id
    )
      return false;
    for (const line of lines) {
      const m = receipt.lines.find((l) => l.lineId === line.id);
      if (
        !m ||
        m.problem ||
        m.variantId ||
        m.recordId !== link.recordId ||
        m.sku !== link.sku ||
        line.sku !== link.sku ||
        m.quantity !== line.quantity
      )
        return false;
      mapped = true;
    }
  }
  return mapped;
}

async function unchanged(ctx, link, plan) {
  const fresh = await ctx.inspect(link);
  const cursor = ctx.store.get(ctx.prefix + "cursor");
  if (!cursor) return false;
  const tail = await ctx.api(
    "/order/events?limit=100&from=" + encodeURIComponent(cursor),
  );
  return (
    fresh.before === plan.before &&
    fresh.available === plan.available &&
    fresh.publication === plan.publication &&
    fresh.endedBy === plan.endedBy &&
    Array.isArray(tail.events) &&
    !tail.events.length
  );
}

async function reconcile(ctx, link, key) {
  const { store, api, inspect, prefix } = ctx;
  const previous = store.get(key) ?? {};
  const { offerId, recordId, sku } = link;
  const result = (status, plan) => ({ offerId, status, ...plan });
  const clear = (status, plan) => {
    store.set(
      key,
      previous.lifecycle
        ? { recordId, sku, lifecycle: previous.lifecycle }
        : plan?.publication === "ACTIVE" &&
            ["ALIGNED", "UPDATED"].includes(status)
          ? { recordId, sku, observedActive: true }
          : {},
    );
    return result(status, plan);
  };
  const path = "/sale/offer-quantity-change-commands/";
  async function confirm(report, command) {
    if (!report || report.id !== command) return result("REVIEW");
    if (!report.completedAt) return result("PENDING");
    const { success, failed, total } = report.taskCount;
    const plan = await inspect(link);
    return clear(
      plan.publication === "ACTIVE" &&
        success === 1 &&
        failed === 0 &&
        total === 1 &&
        plan.available === plan.before
        ? "UPDATED"
        : "REVIEW",
      plan,
    );
  }
  if (previous?.command) {
    if (previous.recordId !== recordId || previous.sku !== sku)
      return result("REVIEW");
    return confirm(await api(path + previous.command), previous.command);
  }
  const plan = await inspect(link);
  const { before, available, publication } = plan;
  const lifecycle = previous.lifecycle;
  const review = () => result("REVIEW", plan);
  if (lifecycle && (previous.recordId !== recordId || previous.sku !== sku))
    return review();
  if (
    !lifecycle &&
    previous.observedActive &&
    previous.recordId === recordId &&
    previous.sku === sku &&
    publication === "ENDED" &&
    plan.endedBy === "EMPTY_STOCK" &&
    before === 0 &&
    available === 0
  ) {
    store.set(key, { recordId, sku, lifecycle: "closed" });
    return result("ALIGNED", plan);
  }
  if (lifecycle === "activating") {
    const report = await api(
      "/sale/offer-publication-commands/" + previous.activation,
    );
    if (!report || report.id !== previous.activation) return review();
    if (!report.completedAt) return result("PENDING", plan);
    if (
      report.taskCount?.success !== 1 ||
      report.taskCount?.failed !== 0 ||
      report.taskCount?.total !== 1
    )
      return review();
    if (publication !== "ACTIVE")
      return Date.now() - previous.at < 180000
        ? result("PENDING", plan)
        : review();
    store.set(key, { recordId, sku, observedActive: true });
    return result(before === available ? "UPDATED" : "REVIEW", plan);
  }
  if (lifecycle === "closing") {
    if (publication !== "ENDED" || before !== 0)
      return Date.now() - previous.at < 180000
        ? result("PENDING", plan)
        : review();
    if (plan.endedBy !== "EMPTY_STOCK") return review();
    store.set(key, { recordId, sku, lifecycle: "closed" });
    return result(available === 0 ? "UPDATED" : "PENDING", plan);
  }
  if (lifecycle) {
    if (publication !== "ENDED" || plan.endedBy !== "EMPTY_STOCK")
      return review();
    if (lifecycle === "restocking") {
      if (before !== previous.target || available !== previous.target)
        return review();
      if (!(await settled(ctx, link)) || !(await unchanged(ctx, link, plan)))
        return review();
      const activation = randomUUID();
      store.set(key, {
        recordId,
        sku,
        lifecycle: "activating",
        activation,
        at: Date.now(),
      });
      await api("/sale/offer-publication-commands/" + activation, {
        publication: { action: "ACTIVATE" },
        offerCriteria: [{ type: "CONTAINS_OFFERS", offers: [{ id: offerId }] }],
      });
      return result("PENDING", plan);
    }
    if (before !== 0) return review();
  } else if (publication !== "ACTIVE") return clear("REVIEW", plan);
  if (before === available && !(available === 0 && publication === "ACTIVE"))
    return clear("ALIGNED", plan);
  const cursor = store.get(prefix + "cursor");
  if (!cursor) return clear("REVIEW", plan);
  if (
    previous?.recordId !== recordId ||
    previous.sku !== sku ||
    previous.cursor !== cursor ||
    previous.before !== before ||
    previous.available !== available ||
    Date.now() - previous.at > ctx.maxAge
  ) {
    store.set(key, {
      recordId,
      sku,
      cursor,
      lifecycle,
      before,
      available,
      at: Date.now(),
    });
    return result("PENDING", plan);
  }
  if (Date.now() - previous.at < 60000) return result("PENDING", plan);
  if (available > 0 && !(await settled(ctx, link)))
    return clear("REVIEW", plan);
  if (!(await unchanged(ctx, link, plan))) return clear("REVIEW", plan);
  if (available === 0 || lifecycle === "closed") {
    store.set(key, {
      recordId,
      sku,
      lifecycle: available === 0 ? "closing" : "restocking",
      target: available,
      at: Date.now(),
    });
    await api("/sale/product-offers/" + offerId, { stock: { available } });
    return result("PENDING", plan);
  }
  // Persist before dispatch. A missing command after a timeout is ambiguous, never issue a second delta.
  const command = randomUUID();
  store.set(key, { recordId, sku, command });
  const report = await api(path + command, {
    modification: { changeType: "GAIN", value: available - before },
    offerCriteria: [{ type: "CONTAINS_OFFERS", offers: [{ id: offerId }] }],
  });
  return confirm(report, command);
}

export async function inventory(ctx, links) {
  const { store, prefix, unsafe } = ctx;
  const ns = prefix + "inventory/";
  const digest = createHash("sha256")
    .update(JSON.stringify(links))
    .digest("hex");
  let cycle = store.get(ns + "cycle");
  if (cycle?.digest !== digest) cycle = { digest, offset: 0, summary: [] };
  const last = store.get(ns + "last");
  if (
    !cycle.offset &&
    last &&
    Date.now() - last >= 0 &&
    Date.now() - last < 60000
  )
    return;
  if (!cycle.offset) store.set(ns + "last", Date.now());
  const rows = [];
  ctx.maxAge = Math.max(180000, Math.ceil(links.length / 10) * 120000);
  ctx.receipts = new Map();
  const batch = links.slice(cycle.offset, cycle.offset + 10);
  ctx.targets = new Set(batch.map((l) => l.offerId));
  for (const link of batch) {
    const key = ns + link.offerId;
    try {
      rows.push(await reconcile(ctx, link, key));
    } catch (error) {
      if (!unsafe(error)) throw error;
      if (!store.get(key)?.command && !store.get(key)?.lifecycle)
        store.set(key, {});
      rows.push({
        offerId: link.offerId,
        status: "REVIEW",
        reason: error.message,
      });
    }
  }
  cycle.summary.push(...rows);
  cycle.offset += rows.length;
  const done = cycle.offset === links.length;
  store.set(ns + "cycle", done ? {} : cycle);
  return { rows, summary: done ? cycle.summary : undefined };
}
