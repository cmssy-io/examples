import { randomUUID } from "node:crypto";
import { required } from "./sale.js";

export function stockLinks(settings) {
  if (!settings.CMSSY_STOCK_LINKS) return [];
  required(
    settings.CMSSY_ALLOW_WRITES === "on" && settings.CMSSY_WORKSPACE,
    "Stock sync requires a workspace and enabled writes",
  );
  let links;
  try {
    links = JSON.parse(settings.CMSSY_STOCK_LINKS);
  } catch {
    throw Error("Invalid CMSSY_STOCK_LINKS JSON");
  }
  required(
    Array.isArray(links) && links.length <= 10,
    "Expected up to ten stock links",
  );
  for (const link of links) {
    required(
      typeof link?.offerId === "string" &&
        /^\d+$/.test(link.offerId) &&
        typeof link.recordId === "string" &&
        /^[a-f0-9]{24}$/.test(link.recordId) &&
        typeof link.sku === "string" &&
        link.sku.trim(),
      "Invalid stock link",
    );
  }
  for (const field of ["offerId", "recordId", "sku"])
    required(
      new Set(links.map((l) => l[field])).size === links.length,
      "Duplicate stock link",
    );
  return links;
}

// The example targets a small Sandbox account. Never infer safety from a truncated history.
async function settled({ api, cms, account }, link) {
  const page = await api("/order/checkout-forms?limit=100");
  if (
    !Array.isArray(page.checkoutForms) ||
    page.totalCount !== page.checkoutForms.length ||
    page.count !== page.totalCount
  )
    return false;
  let mapped = false;
  for (const f of page.checkoutForms) {
    if (f.status === "CANCELLED") continue;
    if (!f.lineItems?.length) return false;
    const lines = f.lineItems.filter((l) => l.offer?.id === link.offerId);
    if (!lines.length) continue;
    if (f.status !== "READY_FOR_PROCESSING") return false;
    const receipt = await cms.result(account, f.id);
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
        line.offer.external?.id !== link.sku ||
        m.quantity !== line.quantity
      )
        return false;
      mapped = true;
    }
  }
  return mapped;
}

async function reconcile(ctx, link, key) {
  const { store, api, inspect, prefix } = ctx;
  const previous = store.get(key);
  const { offerId, recordId, sku } = link;
  const result = (status, plan) => ({ offerId, status, ...plan });
  const clear = (status, plan) => {
    store.set(key, {});
    return result(status, plan);
  };
  const path = "/sale/offer-quantity-change-commands/";
  async function confirm(report, command) {
    if (!report || report.id !== command) return result("REVIEW");
    if (!report.completedAt) return result("PENDING");
    const { success, failed, total } = report.taskCount;
    const plan = await inspect(link);
    return clear(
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
  const { before, available } = plan;
  if (before === available) return clear("ALIGNED", plan);
  const cursor = store.get(prefix + "cursor");
  if (!cursor || available === 0) return clear("REVIEW", plan);
  if (
    previous?.recordId !== recordId ||
    previous.sku !== sku ||
    previous.cursor !== cursor ||
    previous.before !== before ||
    previous.available !== available ||
    Date.now() - previous.at > 180000
  ) {
    store.set(key, {
      recordId,
      sku,
      cursor,
      before,
      available,
      at: Date.now(),
    });
    return result("PENDING", plan);
  }
  if (Date.now() - previous.at < 60000) return result("PENDING", plan);
  if (!(await settled(ctx, link))) return clear("REVIEW", plan);
  const fresh = await inspect(link);
  const tail = await api(
    "/order/events?limit=100&from=" + encodeURIComponent(cursor),
  );
  if (
    fresh.before !== before ||
    fresh.available !== available ||
    tail.events.length
  )
    return clear("REVIEW", fresh);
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
  const last = store.get(ns + "last");
  if (last && Date.now() - last >= 0 && Date.now() - last < 60000) return;
  store.set(ns + "last", Date.now());
  const rows = [];
  for (const link of links) {
    const key = ns + link.offerId;
    try {
      rows.push(await reconcile(ctx, link, key));
    } catch (error) {
      if (!unsafe(error)) throw error;
      if (!store.get(key)?.command) store.set(key, {});
      rows.push({
        offerId: link.offerId,
        status: "REVIEW",
        reason: error.message,
      });
    }
  }
  return rows;
}
