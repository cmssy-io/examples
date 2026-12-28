import { createHash, randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { channelLinks, inventory, stockLinks } from "./inventory.js";
import { channelSale, sale, required, minor } from "./sale.js";

function valid(id) {
  required(typeof id === "string" && /^[A-Za-z0-9_-]+$/.test(id), "Invalid ID");
  return id;
}

export async function connect(api, cms, store, settings) {
  const channel = channelLinks(settings);
  const account = valid((await api("/me")).id);
  required(
    account === settings.ALLEGRO_SELLER_ID,
    "Wrong seller, check ALLEGRO_SELLER_ID",
  );
  const prefix =
    (settings.CMSSY_WORKSPACE ? settings.CMSSY_WORKSPACE + "/" : "") +
    account +
    "/";
  const form = async (id) => {
    const f = await api("/order/checkout-forms/" + valid(id));
    required(f.id === id, "Unexpected order");
    return f;
  };
  function review(id, orderId, status) {
    store.set(prefix + "review/" + id, { orderId, status });
    return status;
  }
  async function settle(f, receipt, doc) {
    const { orderId } = receipt;
    if (!orderId) return "WAITING_FOR_ORDER";
    const payment = f.payment;
    if (payment?.type === "CASH_ON_DELIVERY" && !payment.paidAmount)
      return "UNPAID";
    const manual = () => review(f.id, orderId, "MANUAL_REVIEW");
    if (
      payment?.type !== "ONLINE" ||
      !payment.finishedAt ||
      !Number.isFinite(Date.parse(payment.finishedAt)) ||
      !payment.id ||
      payment.reconciliation ||
      f.surcharges?.length ||
      !payment.paidAmount ||
      payment.paidAmount.currency !== doc.currency ||
      minor(payment.paidAmount) !== doc.totals.total ||
      doc.totals.total <= 0
    )
      return manual();
    const local = await cms.details(orderId);
    if (
      local?.id !== orderId ||
      local.currency !== doc.currency ||
      local.total !== doc.totals.total ||
      local.state !== "open" ||
      !["unpaid", "paid"].includes(local.paymentStatus)
    )
      return manual();
    let result;
    try {
      result = await cms.recordPayment({
        orderId,
        amount: doc.totals.total,
        reference: "allegro:" + account + ":" + valid(payment.id),
        provider: "allegro",
        paidAt: new Date(payment.finishedAt).toISOString(),
      });
    } catch (error) {
      if (error?.code === "PAYMENT_BEFORE_WORKSPACE") return manual();
      throw error;
    }
    required(
      result?.id === orderId && result.paymentStatus === "paid",
      "Payment unconfirmed",
    );
    return "PAID";
  }
  // Persist the pre-cancel comparison before either side effect. Never infer
  // a gain from an old cancellation or from an unrelated inventory difference.
  async function snapshot(f, receipt) {
    const lines = [];
    const seen = new Set();
    if (
      !channel &&
      !receipt.blocked &&
      f.lineItems?.length === receipt.lines?.length
    ) {
      for (const line of f.lineItems) {
        const { id, quantity } = line;
        const sku = line.offer?.external?.id;
        const mapped = receipt.lines.find((l) => l.lineId === id);
        if (
          !sku ||
          mapped?.quantity !== quantity ||
          mapped.variantId ||
          mapped.sku !== sku ||
          seen.has(sku) ||
          !Number.isSafeInteger(quantity) ||
          quantity <= 0
        )
          return [];
        seen.add(sku);
        const plan = await inspect(f, id, receipt).catch((e) => {
          if (e instanceof UnsafeStock) return null;
          throw e;
        });
        if (!plan) return [];
        lines.push({
          ...plan,
          id,
          quantity,
          sku,
          recordId: mapped.recordId,
          command: randomUUID(),
        });
      }
    }
    return lines;
  }
  async function restore(key, journal, f, receipt) {
    if (!journal || journal.orderId !== receipt.orderId) return "REVIEW";
    if (channel) {
      journal.status = "REVIEW";
      store.set(key, journal);
      review(f.id, receipt.orderId, "STOCK_REVIEW");
      return "REVIEW";
    }
    if (journal.status) return journal.status;
    for (const entry of journal.lines) {
      if (entry.status) continue;
      const path = "/sale/offer-quantity-change-commands/" + entry.command;
      const read = () =>
        inspect(f, entry.id, receipt).catch((e) => {
          if (e instanceof UnsafeStock) return null;
          throw e;
        });
      const match = receipt.lines.find((l) => l.lineId === entry.id);
      const aligned = (p) =>
        p?.offerId === entry.offerId && p.available === p.before;
      let report = entry.sent ? await api(path) : null;
      if (!report) {
        const now = await read();
        const line = f.lineItems.find((l) => l.id === entry.id);
        if (aligned(now)) entry.status = "ALIGNED";
        else if (
          !now ||
          match?.recordId !== entry.recordId ||
          match.quantity !== entry.quantity ||
          now.offerId !== entry.offerId ||
          line.offer.external.id !== entry.sku ||
          line.quantity !== entry.quantity ||
          entry.before !== entry.available ||
          now.before !== entry.before ||
          now.available !== entry.available + entry.quantity ||
          Date.now() - journal.created > 600000
        )
          entry.status = "REVIEW";
        else {
          entry.sent = true;
          store.set(key, journal);
          report = await api(path, {
            modification: { changeType: "GAIN", value: entry.quantity },
            offerCriteria: [
              { type: "CONTAINS_OFFERS", offers: [{ id: entry.offerId }] },
            ],
          });
        }
      }
      if (!entry.status) {
        for (let i = 0; i < 8 && !report?.completedAt; i++) {
          await delay(800);
          report = await api(path);
        }
        required(
          report?.id === entry.command && report.completedAt,
          "Pending stock command",
        );
        const { total, failed, success } = report.taskCount;
        entry.status =
          total === 1 && success === 1 && failed === 0 && aligned(await read())
            ? "RESTORED"
            : "REVIEW";
      }
      store.set(key, journal);
    }
    const statuses = journal.lines.map((l) => l.status);
    journal.status =
      !statuses.length || statuses.includes("REVIEW")
        ? "REVIEW"
        : statuses.includes("RESTORED")
          ? "RESTORED"
          : "ALIGNED";
    if (journal.status === "REVIEW")
      review(f.id, receipt.orderId, "STOCK_REVIEW");
    store.set(key, journal);
    return journal.status;
  }
  async function order(id, write = false) {
    const f = await form(id);
    if (f.status === "CANCELLED") {
      const current = await cms.result(account, id);
      if (!current) return { status: "NOT_IMPORTED" };
      if (!current.orderId) {
        if (write)
          store.set(prefix + "review/" + id, {
            status: "CANCELLED_BEFORE_MAPPING",
            sale: current.id,
          });
        return { status: "CANCELLED_BEFORE_MAPPING" };
      }
      const { state, paymentStatus } = await cms.details(current.orderId);
      const key = prefix + "cancel/" + id;
      let journal = store.get(key);
      const finish = async () => ({
        status: "CANCELED",
        stockSync: await restore(key, journal, f, current),
      });
      if (state === "canceled")
        return write && journal ? finish() : { status: "CANCELED" };
      required(state === "open", "Closed order requires review");
      if (
        (paymentStatus !== "unpaid" && paymentStatus !== "refunded") ||
        (paymentStatus === "unpaid" &&
          f.payment?.paidAmount &&
          minor(f.payment.paidAmount) > 0)
      ) {
        if (write) review(id, current.orderId, "REFUND_REQUIRED");
        return { status: "REFUND_REQUIRED" };
      }
      if (!write) return { status: "WOULD_CANCEL" };
      if (!journal) {
        journal = {
          orderId: current.orderId,
          created: Date.now(),
          lines: await snapshot(f, current),
        };
        store.set(key, journal);
      }
      await cms.cancel(current.orderId);
      required(
        (await cms.state(current.orderId)) === "canceled",
        "Cancellation unconfirmed",
      );
      return finish();
    }
    if (["BOUGHT", "FILLED_IN"].includes(f.status))
      return { status: "WAITING" };
    const doc = channel
      ? channelSale(f, account, settings, channel.links, channel.namespace)
      : sale(f, account, settings);
    const check = async () => {
      try {
        return await cms.check(doc);
      } catch (error) {
        if (!channel || error?.code !== "CONFLICT") throw error;
        legacy = true;
        return cms.check(sale(f, account, settings));
      }
    };
    if (!write) return check();
    let previous,
      legacy = false;
    if (channel) {
      previous = await cms.result(account, id, true);
      if (previous) {
        // Keep the original document hash across a legacy-to-channel cutover.
        const checked = await check();
        required(checked?.imported, "Sale replay mismatch");
      } else {
        const used = new Set(
          doc.lines.map((line) => line.offer.externalOfferId),
        );
        const records = new Map(
          channel.links
            .filter((link) => used.has(link.offerId))
            .map((link) => [link.recordId, link.sku]),
        );
        for (const [recordId, sku] of records) {
          const product = await cms.product(recordId);
          required(
            product?.id === recordId &&
              product.sku === sku &&
              product.hasVariants === false,
            "Product link changed",
          );
        }
      }
    }
    const result = previous ?? (await cms.import(doc, Boolean(channel)));
    required(
      result.account === account && result.saleId === id,
      "Incorrect import receipt",
    );
    if (channel) {
      required(
        result.status === "IMPORTED" && result.orderId && !result.blocked,
        "Sale awaits mapping",
      );
      const links = new Map(channel.links.map((link) => [link.offerId, link]));
      const mapped = new Map(result.lines.map((line) => [line.lineId, line]));
      for (const line of doc.lines) {
        const hit = mapped.get(line.id);
        required(
          hit?.recordId === links.get(line.offer.externalOfferId).recordId &&
            !hit.variantId &&
            hit.quantity === line.quantity &&
            hit.sku === line.sku &&
            (legacy || hit.offerSource?.status === "MATCHED"),
          "Sale mapping changed",
        );
      }
    }
    store.set(prefix + "order/" + id, result);
    return { ...result, payment: await settle(f, result, doc) };
  }
  async function events() {
    const key = prefix + "cursor";
    const cursor = store.get(key);
    const page = await api(
      "/order/events?limit=100" + (cursor ? "&from=" + valid(cursor) : ""),
    );
    const records = [];
    for (const ev of page.events) {
      const id = valid(ev.order.checkoutForm.id);
      if (ev.order.seller?.id)
        required(ev.order.seller.id === account, "Wrong event account");
      if (
        [
          "READY_FOR_PROCESSING",
          "BUYER_CANCELLED",
          "AUTO_CANCELLED",
          "BUYER_MODIFIED",
        ].includes(ev.type)
      ) {
        const result = await order(id, true);
        records.push({
          id,
          status: result.status,
          blocked: result.blocked,
          payment: result.payment,
          stockSync: result.stockSync,
        });
      } else
        required(
          ["BOUGHT", "FILLED_IN", "FULFILLMENT_STATUS_CHANGED"].includes(
            ev.type,
          ),
          "Unknown event",
        );
      store.set(key, valid(ev.id));
    }
    return { read: page.events.length, records };
  }
  async function* refundPages(filter = "") {
    for (let offset = 0; ; offset += 100) {
      const page = await api(
        "/payments/refunds?" + filter + "limit=100&offset=" + offset,
      );
      yield* page.refunds;
      if (page.refunds.length < 100) return;
    }
  }
  function refundAction(status) {
    if (status === "SUCCESS") return "COMPLETED";
    if (status === "WAITING" || status === "IN_PROGRESS") return "WAIT";
    return "MANUAL_REVIEW";
  }
  function saveRefund(r, orderId) {
    const row = {
      id: valid(r.id),
      orderId,
      saleId: valid(r.order.id),
      status: r.status,
      amountPLNMinor: minor(r.totalValue),
      action: refundAction(r.status),
    };
    const key = prefix + "refund/" + row.id;
    const prev = store.get(key);
    required(
      !prev || (prev.saleId === row.saleId && prev.orderId === orderId),
      "Refund identity changed",
    );
    const changed =
      !prev ||
      prev.status !== row.status ||
      prev.action !== row.action ||
      prev.amountPLNMinor !== row.amountPLNMinor;
    if (changed) store.set(key, row);
    return { row, changed };
  }
  async function refunds(id) {
    const result = await cms.result(account, valid(id));
    required(result?.orderId, "Import order first");
    const rows = [];
    for await (const r of refundPages("order.id=" + id + "&")) {
      required(r.order.id === id, "Wrong refund order");
      rows.push(saveRefund(r, result.orderId).row);
    }
    return rows;
  }
  // Sandbox has a small history. Scan it to discover new refunds even when
  // Allegro emits no corresponding checkout event.
  async function scanRefunds() {
    const rows = new Map();
    const changes = [];
    const fetched = [];
    for await (const refund of refundPages()) fetched.push(refund);
    for (const r of fetched) {
      const id = valid(r.order.id);
      const receipt = store.get(prefix + "order/" + id);
      const prior = store.get(prefix + "refund/" + valid(r.id));
      const orderId =
        receipt?.account === account && receipt.saleId === id
          ? receipt.orderId
          : prior?.saleId === id
            ? prior.orderId
            : null;
      if (!orderId) continue;
      const { row, changed } = saveRefund(r, orderId);
      rows.set(row.id, row);
      if (changed)
        changes.push({ id: row.id, status: row.status, action: row.action });
    }
    return { changes, rows };
  }
  async function refreshRefunds() {
    return (await scanRefunds()).changes;
  }
  async function reportRefunds(rows, state, page) {
    if (settings.CMSSY_SYNC_REPORTS !== "on") return;
    const ns = prefix + "refund/";
    const missing = Array.from(store.keys(ns))
      .filter(
        (key) =>
          key.startsWith(ns) &&
          !rows.has(key.slice(ns.length)) &&
          store.get(key).status !== "SUCCESS",
      )
      .sort();
    const current = [...rows.values()];
    if (!current.length && !missing.length) return;
    const result =
      missing.length || current.some((r) => r.action === "MANUAL_REVIEW")
        ? "REVIEW"
        : current.some((r) => r.action === "WAIT")
          ? "PENDING"
          : "SUCCESS";
    const snapshot = current
      .map((r) => [r.id, r.status, r.amountPLNMinor])
      .sort(([a], [b]) => a.localeCompare(b));
    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          settings.CMSSY_REPORT_TARGET,
          result,
          missing,
          snapshot,
        ]),
      )
      .digest("hex");
    if (digest === state.reportedRefunds) return;
    delete state.reportedRefunds;
    store.set(prefix + "sync", state);
    if (await report("REFUNDS", result, current.length))
      state.reportedRefunds = digest;
    else page.reportFailed = true;
  }
  // Diagnostics must never roll back an event cursor or include remote error text.
  async function report(area, result, count) {
    if (settings.CMSSY_SYNC_REPORTS !== "on") return true;
    try {
      await cms.reportSync({ area, result, count });
      return true;
    } catch {
      return false;
    }
  }
  async function monitored(area, read) {
    try {
      return await read();
    } catch (error) {
      if (area === "INVENTORY") store.set(prefix + "inventory/report", {});
      await report(area, "FAILED", 0);
      throw error;
    }
  }
  async function sync() {
    const links = stockLinks(settings);
    const page = await monitored("ORDERS", events);
    const key = prefix + "sync";
    const state = store.get(key) ?? {};
    state.ordersAt = Date.now();
    if (page.read) state.lastPage = page;
    store.set(key, state);
    if (page.records.length) {
      const review = page.records.some(
        (r) =>
          r.blocked ||
          !["IMPORTED", "CANCELED"].includes(r.status) ||
          r.payment === "MANUAL_REVIEW" ||
          r.stockSync === "REVIEW",
      );
      if (
        !(await report(
          "ORDERS",
          review ? "REVIEW" : "SUCCESS",
          page.records.length,
        ))
      )
        page.reportFailed = true;
    }
    if (!state.refundsAt || Date.now() - state.refundsAt >= 300000) {
      let scan;
      try {
        scan = await scanRefunds();
      } catch (error) {
        delete state.reportedRefunds;
        store.set(key, state);
        await report("REFUNDS", "FAILED", 0);
        throw error;
      }
      const { changes, rows } = scan;
      await reportRefunds(rows, state, page);
      state.refundsAt = Date.now();
      if (changes.length) {
        state.refundChanges = changes;
        page.refundChanges = changes;
      }
      store.set(key, state);
    }
    if (links.length && page.read < 100) {
      const batch = await monitored("INVENTORY", () =>
        inventory(
          {
            store,
            prefix,
            account,
            api,
            cms,
            inspect: (link) => inspectLink(link, true),
            unsafe: (e) =>
              e instanceof UnsafeStock || e?.code === "OFFER_NOT_FOUND",
          },
          links,
        ),
      );
      if (batch) page.inventory = batch.rows;
      if (batch?.summary) {
        const rows = batch.summary;
        const result = rows.some((r) => r.status === "REVIEW")
          ? "REVIEW"
          : rows.some((r) => r.status === "PENDING")
            ? "PENDING"
            : "SUCCESS";
        const reportKey = prefix + "inventory/report";
        const last = store.get(reportKey);
        const snapshot = JSON.stringify([settings.CMSSY_REPORT_TARGET, rows]);
        if (
          settings.CMSSY_SYNC_REPORTS === "on" &&
          (last?.snapshot !== snapshot || Date.now() - last.at >= 3600000)
        ) {
          store.set(reportKey, {});
          if (await report("INVENTORY", result, rows.length))
            store.set(reportKey, { snapshot, at: Date.now() });
          else page.reportFailed = true;
        }
      }
    }
    return page;
  }
  async function returns(id) {
    const result = await cms.result(account, valid(id));
    required(result?.orderId, "Import order first");
    const rows = [];
    for (let offset = 0; ; offset += 100) {
      const page = await api(
        "/order/customer-returns?orderId=" + id + "&limit=100&offset=" + offset,
      );
      for (const r of page.customerReturns) {
        required(r.orderId === id, "Wrong return order");
        const item = {
          id: valid(r.id),
          orderId: result.orderId,
          saleId: id,
          status: r.status ?? "UNKNOWN",
          items: r.items.map(({ offerId, quantity }) => ({
            offerId,
            quantity,
          })),
          action: "MANUAL_REVIEW",
        };
        store.set(prefix + "return/" + item.id, item);
        rows.push(item);
      }
      if (page.customerReturns.length < 100) return rows;
    }
  }
  class UnsafeStock extends Error {}
  function safe(condition, message) {
    if (!condition) throw new UnsafeStock(message);
  }
  async function inspect(f, lineId, receipt) {
    const line = f.lineItems.find((l) => l.id === lineId);
    const match = receipt?.lines.find((l) => l.lineId === lineId);
    safe(
      receipt?.orderId &&
        !receipt.blocked &&
        match?.recordId &&
        !match.problem &&
        line?.offer?.external?.id,
      "Missing mapped sale",
    );
    safe(
      !match.variantId && match.sku === line.offer.external.id,
      "Product SKU or variant mismatch",
    );
    return inspectLink({
      recordId: match.recordId,
      sku: match.sku,
      offerId: line.offer.id,
    });
  }
  async function inspectLink(
    { recordId, sku, offerId },
    includePublication = false,
  ) {
    const product = await cms.product(recordId);
    safe(
      product?.id === recordId && !product.hasVariants && product.sku === sku,
      "Product SKU or variant mismatch",
    );
    const offer = await api("/sale/product-offers/" + valid(offerId));
    safe(
      offer.id === offerId && offer.external?.id === sku,
      "Offer SKU changed",
    );

    const level = await cms.stock({ recordId });
    safe(
      level.recordId === recordId &&
        !level.variantId &&
        level.tracked &&
        !level.withdrawn &&
        !level.stale &&
        level.owner === "NATIVE",
      "Unsafe stock source",
    );
    const before = offer.stock.available;
    const available = level.available;
    safe(
      [before, available].every((n) => Number.isSafeInteger(n) && n >= 0),
      "Invalid stock",
    );
    return {
      offerId: offer.id,
      before,
      available,
      ...(includePublication
        ? {
            publication: offer.publication?.status,
            endedBy: offer.publication?.endedBy ?? null,
          }
        : {}),
    };
  }
  async function stock(id, lineId, write = false) {
    required(
      !channel || !write,
      "Legacy stock writes are disabled in channel mode",
    );
    const f = await form(id);
    const receipt = await cms.result(account, id);
    const plan = await inspect(f, lineId, receipt);
    const { before, available, offerId } = plan;
    const path = "/sale/product-offers/" + offerId;
    if (!write || available === before) return plan;
    required(
      available < before,
      "Increase requires reconciliation of pending sales",
    );
    const ack = await api(path, { stock: { available } });
    if (ack.pending) return { ...plan, pending: true };
    required(
      (await api(path)).stock.available === available,
      "Stock update unconfirmed",
    );
    return { ...plan, verified: true };
  }
  return { order, events, refunds, refreshRefunds, sync, returns, stock };
}
