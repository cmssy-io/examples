import { randomBytes } from "node:crypto";
import { digest } from "./config.mjs";

export class FakeCmssyError extends Error {
  name = "CmssyError";
  constructor(code) {
    super("Cmssy refused: " + code);
    this.code = code;
  }
}

export function tickingClock(start = "2026-01-05T09:00:00.000Z", stepMs = 1000) {
  let at = Date.parse(start);
  return () => new Date((at += stepMs));
}

const LEASE_MS = 300_000;
const FRESH_MS = 15 * 60_000;
const OPERATIONS = [
  "PUBLISH",
  "UPDATE_CONTENT",
  "UPDATE_PRICE",
  "UPDATE_STOCK",
  "PAUSE",
  "RESUME",
  "END",
  "IMPORT",
];
const OPEN = new Set(["PENDING", "CLAIMED", "UNKNOWN"]);
const ERROR_CODES = new Set([
  "INVALID_FIELD",
  "UNSUPPORTED",
  "RATE_LIMITED",
  "REJECTED",
  "UNAVAILABLE",
]);
const INTENT = { PUBLISH: "ACTIVE", END: "ENDED", PAUSE: "PAUSED", RESUME: "ACTIVE" };

const refuse = (code) => {
  throw new FakeCmssyError(code);
};
const sameMoney = (a, b) =>
  a?.amountMinor === b?.amountMinor && a?.currency === b?.currency;

export function createFakeCmssy({
  workspaceId,
  accountId,
  clock = () => new Date(),
  faults,
}) {
  let sequence = 0;
  const id = () => (++sequence).toString(16).padStart(24, "0");
  const now = () => clock().getTime();
  const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
  const calls = [];
  const assignmentRevision = 1;
  let declaration = null;
  const categories = { generation: 0, items: new Map(), stage: null, last: null };
  const schemaRequests = [];
  const schemas = new Map();
  const listings = new Map();
  const commands = new Map();
  const products = new Map();
  const sales = new Map();
  const imports = new Map();

  async function call(name, args, run) {
    calls.push(name);
    await faults?.(`cmssy.${name}:before`, args);
    const result = run();
    await faults?.(`cmssy.${name}:after`, args);
    return structuredClone(result);
  }
  function own(account, revision) {
    if (account !== accountId) refuse("FORBIDDEN");
    if (revision !== undefined && revision !== assignmentRevision)
      refuse("STALE_ASSIGNMENT");
  }
  const declares = (operation) =>
    declaration?.operations.some((entry) => entry.operation === operation);

  const capabilities = () => ({
    assignmentRevision,
    contractVersion: 1,
    declarationRevision: declaration?.declarationRevision ?? 0,
    operations: declaration?.operations ?? [],
    priceContractVersion: declaration?.priceContractVersion ?? null,
    stockContractVersion: declaration?.stockContractVersion ?? null,
    status: !declaration
      ? "MISSING"
      : declaration.operations.length
        ? "READY"
        : "WITHDRAWN",
  });

  function announce(input) {
    own(input.accountId, input.assignmentRevision);
    if (input.contractVersion !== 1) refuse("UNSUPPORTED_VERSION");
    const declared = new Map();
    for (const { operation, kinds } of input.operations) {
      if (!OPERATIONS.includes(operation) || declared.has(operation) || !kinds?.length)
        refuse("INVALID_INPUT");
      declared.set(operation, kinds);
    }
    for (const kind of declared.get("PUBLISH") ?? [])
      if (!declared.get("END")?.includes(kind)) refuse("INVALID_INPUT");
    const price = input.priceContractVersion ?? null;
    const stock = input.stockContractVersion ?? null;
    if ((price !== null && price !== 2) || (stock !== null && stock !== 3))
      refuse("UNSUPPORTED_VERSION");
    if (price && !declared.has("PUBLISH") && !declared.has("UPDATE_PRICE"))
      refuse("INVALID_INPUT");
    if (stock && !declared.has("UPDATE_STOCK")) refuse("INVALID_INPUT");
    const operations = OPERATIONS.filter((op) => declared.has(op)).map(
      (operation) => ({ operation, kinds: declared.get(operation) }),
    );
    const revision = declaration?.declarationRevision ?? 0;
    const next = {
      operations,
      priceContractVersion: price,
      stockContractVersion: stock,
    };
    const same =
      declaration &&
      digest({ ...declaration, declarationRevision: 0 }) ===
        digest({ ...next, declarationRevision: 0 });
    if (
      same &&
      (input.expectedRevision === revision ||
        input.expectedRevision === revision - 1)
    )
      return capabilities();
    if (input.expectedRevision !== revision) refuse("STALE_REVISION");
    declaration = { ...next, declarationRevision: revision + 1 };
    return capabilities();
  }

  function reportCategories({ page }) {
    const { last, stage } = categories;
    if (last?.snapshotId === page.snapshotId) {
      if (page.baseGeneration !== last.baseGeneration) refuse("CONFLICT");
      return {
        generation: last.generation,
        page: page.page,
        complete: page.page === last.pages - 1,
      };
    }
    if (page.baseGeneration !== categories.generation) refuse("CONFLICT");
    const current = stage?.snapshotId === page.snapshotId ? stage : null;
    if (current && page.page < current.pages.length)
      return { generation: categories.generation, page: page.page, complete: false };
    if (page.page !== (current?.pages.length ?? 0)) refuse("CONFLICT");
    const next = current ?? { snapshotId: page.snapshotId, pages: [] };
    next.pages.push(page.items);
    categories.stage = next;
    if (!page.last)
      return { generation: categories.generation, page: page.page, complete: false };
    categories.items = new Map(next.pages.flat().map((item) => [item.id, item]));
    categories.last = {
      snapshotId: page.snapshotId,
      baseGeneration: page.baseGeneration,
      generation: ++categories.generation,
      pages: next.pages.length,
    };
    categories.stage = null;
    return { generation: categories.generation, page: page.page, complete: true };
  }

  function reportSchema(input) {
    if (input.contractVersion !== 1) refuse("UNSUPPORTED_VERSION");
    if (categories.items.get(input.categoryId)?.schemaVersion !== input.version)
      refuse("STALE_REVISION");
    if (!Array.isArray(input.schema?.fields) || !input.schema.fields.length)
      refuse("BAD_USER_INPUT");
    const known = schemas.get(input.categoryId);
    const schemaDigest = digest(input.schema);
    const conflict = known?.version === input.version && known.digest !== schemaDigest;
    if (!conflict)
      schemas.set(input.categoryId, { version: input.version, digest: schemaDigest });
    const at = schemaRequests.findIndex(
      (r) =>
        r.categoryId === input.categoryId &&
        r.requestRevision === input.requestRevision,
    );
    if (at >= 0) schemaRequests.splice(at, 1);
    return { version: input.version, digest: schemaDigest, conflict };
  }

  const view = (c) => ({
    commandId: c.commandId,
    listingId: c.listingId,
    accountId,
    operation: c.operation,
    contractVersion: c.contractVersion,
    assignmentRevision,
    listingRevision: c.listingRevision,
    status: c.status,
    attempt: c.attempt,
    error: c.error,
    leaseUntil: iso(c.leaseUntil),
    retryAfter: iso(c.retryAfter),
  });
  const openBinding = (listing) => listing.bindings.find((b) => b.validTo === null);
  const blocked = (c) =>
    [...commands.values()].some(
      (other) =>
        other.listingId === c.listingId &&
        other.commandId < c.commandId &&
        OPEN.has(other.status),
    );
  function forWrite(args) {
    own(args.accountId, args.assignmentRevision);
    const c = commands.get(args.commandId) ?? refuse("FORBIDDEN");
    if (args.contractVersion !== c.contractVersion) refuse("UNSUPPORTED_VERSION");
    if (args.listingRevision !== c.listingRevision) refuse("STALE_REVISION");
    return c;
  }
  function page(rows, key, { after = null, first = 20 }) {
    if (!Number.isInteger(first) || first < 1 || first > 100) refuse("INVALID_INPUT");
    const cursor = (row) => String(row[key]).padStart(24, "0");
    const rest = rows.filter((row) => after === null || cursor(row) > after);
    return {
      items: rest.slice(0, first),
      nextCursor: rest.length > first ? cursor(rest[first - 1]) : null,
    };
  }

  function claim(args) {
    const c = forWrite(args);
    if (
      c.status !== "PENDING" ||
      blocked(c) ||
      (c.retryAfter !== null && c.retryAfter > now())
    )
      refuse("CONFLICT");
    const binding = openBinding(listings.get(c.listingId));
    if (c.operation === "PUBLISH" ? binding : !binding) refuse("CONFLICT");
    const leaseToken = randomBytes(32).toString("base64url");
    const claimedAt = now();
    Object.assign(c, {
      status: "CLAIMED",
      attempt: c.attempt + 1,
      claimedAt,
      leaseToken,
      leaseUntil: claimedAt + LEASE_MS,
    });
    return {
      command: view(c),
      leaseToken,
      payload: {
        usable: true,
        operation: c.operation,
        contractVersion: c.contractVersion,
        ...(c.payload?.content && { fields: c.payload }),
        price: c.payload?.price,
        stock: c.payload?.stock,
        ...(binding && { offer: {
          namespace: binding.namespace,
          externalOfferId: binding.externalOfferId,
        } }),
      },
    };
  }

  function reject(c, error, retryAfter = null) {
    Object.assign(c, { status: "REJECTED", error, retryAfter });
    listings.get(c.listingId).syncStatus = "FAILED";
    for (const next of commands.values())
      if (next.listingId === c.listingId && next.commandId > c.commandId && OPEN.has(next.status))
        Object.assign(next, {
          status: "REJECTED",
          error: { code: "DEPENDENCY_FAILED", field: null },
        });
  }

  function report(args) {
    const { outcome, observedPrice = null, observedStock = null } = args;
    const { namespace = null, externalOfferId = null } = args;
    const { errorCode = null, field = null, retryAfterSeconds = null } = args;
    const done = outcome === "SUCCEEDED";
    if (
      !["SUCCEEDED", "REJECTED", "UNKNOWN"].includes(outcome) ||
      (observedStock !== null) !== (done && args.contractVersion === 3) ||
      (observedPrice !== null) !== (done && args.contractVersion === 2) ||
      (!done && (namespace !== null || externalOfferId !== null)) ||
      (outcome !== "REJECTED" &&
        (errorCode !== null || field !== null || retryAfterSeconds !== null)) ||
      (errorCode !== null && !ERROR_CODES.has(errorCode)) ||
      (field !== null && errorCode !== "INVALID_FIELD") ||
      (retryAfterSeconds !== null && errorCode !== "RATE_LIMITED")
    )
      refuse("INVALID_INPUT");
    const c = forWrite(args);
    if (c.leaseToken !== args.leaseToken) refuse("FORBIDDEN");
    if (args.offerCreatedAt != null && (!done || c.operation !== "PUBLISH")) refuse("INVALID_INPUT");
    const reportHash = digest({
      ...(args.offerCreatedAt != null && { offerCreatedAt: args.offerCreatedAt }),
      outcome,
      namespace,
      externalOfferId,
      errorCode,
      field,
      retryAfterSeconds,
      observedPrice,
      observedStock,
    });
    if (c.reportHash) {
      if (c.reportHash !== reportHash) refuse("IDEMPOTENCY_CONFLICT");
      return view(c);
    }
    if (c.status !== "CLAIMED" || c.leaseUntil <= now()) refuse("CONFLICT");
    const listing = listings.get(c.listingId);
    if (outcome === "UNKNOWN") {
      Object.assign(c, { status: "UNKNOWN", reportHash });
      listing.syncStatus = "REVIEW";
      return view(c);
    }
    if (outcome === "REJECTED") {
      reject(
        c,
        { code: errorCode ?? "REJECTED", field },
        retryAfterSeconds === null ? null : now() + 1000 * retryAfterSeconds,
      );
      c.reportHash = reportHash;
      return view(c);
    }
    const seenAt = Date.parse((observedPrice ?? observedStock)?.observedAt ?? "");
    if ((observedPrice ?? observedStock) && !(seenAt >= c.claimedAt && seenAt <= now()))
      refuse("INVALID_INPUT");
    const sent = c.payload?.stock;
    if (
      observedStock &&
      observedStock.sourceVersion === sent.sourceVersion &&
      observedStock.quantity !== sent.expectedQuantity
    )
      refuse("INVALID_INPUT");
    const binding = openBinding(listing);
    if (c.operation === "PUBLISH") {
      if (!namespace || !externalOfferId) refuse("INVALID_INPUT");
      if (binding) refuse("CONFLICT");
      const raw = args.offerCreatedAt;
      const at = now();
      const created = raw == null ? at : Date.parse(raw);
      const precision = 10 ** (3 - Math.min(3, raw?.match(/\.(\d+)/)?.[1]?.length ?? 0));
      if (!Number.isFinite(created) || created + precision <= c.claimedAt ||
          created > at || (raw != null && observedPrice && created > seenAt)) refuse("INVALID_INPUT");
      const validFrom = Math.max(created, c.claimedAt);
      for (const other of listings.values())
        if (other.bindings.some((b) => b.namespace === namespace && b.externalOfferId === externalOfferId &&
            (b.validTo === null || b.validTo > validFrom))) refuse("CONFLICT");
      listing.bindings.push({ namespace, externalOfferId, validFrom, validTo: null });
    } else {
      if (
        !binding ||
        (namespace !== null && binding.namespace !== namespace) ||
        (externalOfferId !== null && binding.externalOfferId !== externalOfferId)
      )
        refuse("CONFLICT");
      if (c.operation === "END") {
        binding.validTo = now();
        listing.stock = null;
      }
    }
    if (observedPrice)
      listing.price = {
        ...listing.price,
        observed: observedPrice,
        conflict: !sameMoney(observedPrice, c.payload.price),
      };
    if (observedStock)
      listing.stock = {
        observedQuantity: observedStock.quantity,
        sourceVersion: observedStock.sourceVersion,
        confirmedAt: seenAt,
        reconciledThrough: null,
      };
    Object.assign(c, { status: "SUCCEEDED", reportHash });
    Object.assign(listing, {
      observedState: INTENT[c.operation] ?? listing.observedState,
      syncStatus: "SYNCED",
    });
    return view(c);
  }

  function observeStock(args) {
    own(args.accountId, args.assignmentRevision);
    const listing = listings.get(args.listingId) ?? refuse("FORBIDDEN");
    if (!declares("UPDATE_STOCK") || declaration.stockContractVersion !== 3)
      refuse("UNSUPPORTED_CAPABILITY");
    const binding = openBinding(listing);
    const seen = args.observedStock;
    const seenAt = Date.parse(seen.observedAt);
    const proof = args.salesReconciledThrough
      ? Date.parse(args.salesReconciledThrough)
      : null;
    if (
      !binding ||
      binding.validFrom > seenAt ||
      binding.namespace !== args.namespace ||
      binding.externalOfferId !== args.externalOfferId
    )
      refuse("CONFLICT");
    if (!(seenAt <= now()) || (proof !== null && proof > now())) refuse("INVALID_INPUT");
    if (now() - seenAt > FRESH_MS) refuse("STALE_REVISION");
    if (
      [...commands.values()].some(
        (c) => c.listingId === listing.listingId && ["CLAIMED", "UNKNOWN"].includes(c.status),
      )
    )
      refuse("CONFLICT");
    if (listing.stock?.confirmedAt > seenAt) refuse("STALE_REVISION");
    listing.stock = {
      observedQuantity: seen.quantity,
      sourceVersion: seen.sourceVersion,
      confirmedAt: seenAt,
      reconciledThrough: proof,
    };
    return true;
  }

  function submitImportPage(args) {
    const session = imports.get(args.sessionId);
    const closed = ["ACTIVATED", "CANCELED"].includes(session?.phase);
    if (!session || closed) refuse("FORBIDDEN");
    const offers = args.offers.map(({ price, ...offer }) => ({
      ...offer,
      ...(price && { price: { amountMinor: price.amountMinor, currency: price.currency } }),
    }));
    const signature = digest({ kinds: args.kinds, offers, final: args.final });
    const source = digest(args.checkpoint);
    const first = args.pass === 1;
    const previous = first ? session.snapshot : session.verification;
    const verifying = ["VERIFYING", "READY"].includes(session.phase);
    const seen = first ? session.digests.length : verifying ? session.nextPage : 0;
    const receipt = {
      sessionId: args.sessionId,
      pass: args.pass,
      nextPage: args.page + 1,
      complete: args.final,
    };
    if (
      !first &&
      verifying &&
      (session.digests[args.page] !== signature || (previous && previous !== source))
    ) {
      session.phase = "CANCELED";
      refuse("CONFLICT");
    }
    if (args.page < seen) {
      if (session.digests[args.page] !== signature || previous !== source)
        refuse("CONFLICT");
      return receipt;
    }
    if (
      session.phase !== (first ? "COLLECTING" : "VERIFYING") ||
      args.page !== session.nextPage
    )
      refuse("CONFLICT");
    if (first) {
      if (previous && previous !== source) refuse("CONFLICT");
      session.digests.push(signature);
      session.items.push(...offers);
      session.snapshot = source;
      if (args.final) session.phase = "REVIEW";
    } else {
      session.verification = source;
      if (args.final) session.phase = "READY";
    }
    session.nextPage++;
    return receipt;
  }

  function attribute(line, soldAt) {
    if (line.offer) {
      const hit = [...listings.values()].find((listing) =>
        listing.bindings.some(
          (b) =>
            b.namespace === line.offer.namespace &&
            b.externalOfferId === line.offer.externalOfferId &&
            b.validFrom <= soldAt &&
            (b.validTo === null || soldAt < b.validTo),
        ),
      );
      if (hit && line.sku && hit.sku === line.sku) return { listing: hit, status: "MATCHED", problem: null };
    }
    const bySku = [...listings.values()].filter((l) => l.sku === line.sku);
    return {
      listing: bySku.length === 1 ? bySku[0] : null,
      status: line.offer ? "UNBOUND" : "MISSING_ID",
      problem: bySku.length === 1 ? null : bySku.length ? "AMBIGUOUS_SKU" : "UNKNOWN_SKU",
    };
  }

  function importSale({ document, stock }) {
    if (stock.mode !== "LOCAL") refuse("BAD_USER_INPUT");
    const { source, saleId, lines, totals } = document;
    const key = JSON.stringify([source.marketplace, source.account, saleId]);
    const documentDigest = digest(document);
    const known = sales.get(key);
    if (known) {
      if (known.documentDigest !== documentDigest) refuse("CONFLICT");
      return known.view;
    }
    const subtotal = lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0);
    if (
      lines.some((l) => l.total !== l.unitPrice * l.quantity - l.discount) ||
      totals.subtotal !== subtotal ||
      totals.total !== subtotal - totals.discount + totals.shipping ||
      totals.tax !== lines.reduce((sum, l) => sum + l.tax, 0)
    )
      refuse("BAD_USER_INPUT");
    const soldAt = Date.parse(document.soldAt);
    const matched = lines.map((line) => ({ line, ...attribute(line, soldAt) }));
    const required = new Map();
    for (const { line } of matched) {
      if (!Number.isSafeInteger(line.quantity) || line.quantity < 1) refuse("BAD_USER_INPUT");
      required.set(line.sku, (required.get(line.sku) ?? 0) + line.quantity);
    }
    const mapped = matched.every(({ listing }) => listing) &&
      [...required].every(([sku, quantity]) => products.get(sku) >= quantity);
    if (mapped)
      for (const [sku, quantity] of required) products.set(sku, products.get(sku) - quantity);
    const sale = {
      id: id(),
      saleId,
      status: mapped ? "IMPORTED" : "NEEDS_MAPPING",
      orderId: mapped ? id() : null,
      blocked: false,
      lines: matched.map(({ line, listing, status, problem }) => ({
        lineId: line.id,
        quantity: line.quantity,
        sku: line.sku ?? null,
        recordId: listing?.recordId ?? null,
        problem,
        offerSource: { status, listingId: listing?.listingId ?? null },
      })),
    };
    sales.set(key, { documentDigest, view: sale });
    return sale;
  }

  function queue(listingId, operation, clientKey) {
    const listing = listings.get(listingId) ?? refuse("NOT_FOUND");
    const repeat = [...commands.values()].find((c) => c.clientKey === clientKey);
    if (repeat) {
      if (repeat.listingId !== listingId || repeat.operation !== operation) refuse("CONFLICT");
      return view(repeat);
    }
    const binding = openBinding(listing);
    if (operation === "PUBLISH" ? binding : !binding) refuse("CONFLICT");
    if (operation === "UPDATE_PRICE" && !listing.price) refuse("UNAVAILABLE");
    if ([...commands.values()].some((c) => c.listingId === listingId && OPEN.has(c.status)))
      refuse("CONFLICT");
    if (!declares(operation)) refuse("UNSUPPORTED_CAPABILITY");
    const priced =
      operation === "UPDATE_PRICE" || (operation === "PUBLISH" && listing.price);
    const contractVersion = operation === "UPDATE_STOCK" ? 3 : priced ? 2 : 1;
    let payload = null;
    if (priced)
      payload = {
        price: {
          ...listing.price.desired,
          priceRevision: digest(listing.price),
          taxRate: 23,
          observed: listing.price.observed ?? null,
        },
      };
    if (operation === "PUBLISH" || operation === "UPDATE_CONTENT") {
      const schema = schemas.get(listing.categoryId) ?? refuse("UNAVAILABLE");
      const content = {
        contractVersion: 1,
        locale: "en",
        title: listing.title,
        description: listing.description,
        media: [],
        attributes: [{ key: "sku", value: listing.sku }],
      };
      payload = {
        ...payload,
        categoryId: listing.categoryId,
        schemaDigest: schema.digest,
        schemaVersion: schema.version,
        values: listing.values,
        clearFields: [],
        content: { ...content, contentRevision: digest(content) },
      };
    }
    if (operation === "UPDATE_STOCK") {
      const seen = listing.stock;
      const quantity = Math.max(0, products.get(listing.sku) ?? 0);
      if (
        declaration.stockContractVersion !== 3 ||
        !seen ||
        now() - seen.confirmedAt > FRESH_MS ||
        (quantity > seen.observedQuantity &&
          !(seen.reconciledThrough >= seen.confirmedAt))
      )
        refuse("UNAVAILABLE");
      payload = {
        stock: {
          quantity,
          stockRevision: digest([quantity, seen]),
          epoch: 1,
          expectedQuantity: seen.observedQuantity,
          sourceVersion: seen.sourceVersion,
        },
      };
    }
    const command = {
      commandId: id(),
      listingId,
      operation,
      contractVersion,
      listingRevision: ++listing.listingRevision,
      status: "PENDING",
      attempt: 0,
      error: null,
      leaseUntil: null,
      retryAfter: null,
      claimedAt: null,
      leaseToken: null,
      reportHash: null,
      clientKey,
      payload,
    };
    commands.set(command.commandId, command);
    listing.syncStatus = "PENDING";
    return view(command);
  }

  const listings_ = {
    effectiveCapabilities: (args) =>
      call("effectiveCapabilities", args, () => (own(args.accountId), capabilities())),
    announceCapabilities: (args) =>
      call("announceCapabilities", args, () => announce(args)),
    schemaRequests: (args) =>
      call("schemaRequests", args, () => {
        own(args.accountId);
        return {
          ...page(schemaRequests, "requestRevision", args),
          generation: categories.generation,
          assignmentRevision,
        };
      }),
    reportCategories: (args) =>
      call("reportCategories", args, () => {
        own(args.accountId, args.assignmentRevision);
        if (args.contractVersion !== 1) refuse("UNSUPPORTED_VERSION");
        return reportCategories(args);
      }),
    reportSchema: (args) =>
      call("reportSchema", args, () => {
        own(args.accountId, args.assignmentRevision);
        return reportSchema(args);
      }),
    openCommands: (args) =>
      call("openCommands", args, () => {
        own(args.accountId);
        const rows = [...commands.values()].filter((c) => OPEN.has(c.status));
        const { items, nextCursor } = page(rows, "commandId", args);
        return { items: items.map(view), nextCursor };
      }),
    command: (args) =>
      call("command", args, () => {
        own(args.accountId);
        return view(commands.get(args.commandId) ?? refuse("FORBIDDEN"));
      }),
    claimCommand: (args) => call("claimCommand", args, () => claim(args)),
    reportCommand: (args) => call("reportCommand", args, () => report(args)),
    observeStock: (args) => call("observeStock", args, () => observeStock(args)),
    submitImportPage: (args) =>
      call("submitImportPage", args, () => submitImportPage(args)),
  };

  return {
    calls,
    listings: listings_,
    sales: {
      check: (doc) => call("sales.check", doc, () => ({ accountId })),
      import: (args) => call("sales.import", args, () => importSale(args)),
      result: (args) =>
        call("sales.result", args, () => {
          const { marketplace, account } = args.source;
          const key = JSON.stringify([marketplace, account, args.saleId]);
          return sales.get(key)?.view ?? null;
        }),
    },
    operator: {
      workspaceId,
      queue,
      createListing({ sku, title, description = null, categoryId, values, price = null }) {
        const listingId = id();
        listings.set(listingId, {
          listingId,
          recordId: id(),
          sku,
          title,
          description,
          categoryId,
          values,
          listingRevision: 1,
          observedState: null,
          syncStatus: null,
          bindings: [],
          stock: null,
          price: price && { desired: price, observed: null, conflict: false },
        });
        return listingId;
      },
      edit(listingId, { price, ...patch }) {
        const listing = listings.get(listingId);
        Object.assign(listing, patch);
        if (price) listing.price = { ...listing.price, desired: price };
      },
      setOnHand: (sku, quantity) => products.set(sku, quantity),
      onHand: (sku) => products.get(sku) ?? 0,
      requestSchema(categoryId) {
        const version = categories.items.get(categoryId)?.schemaVersion;
        if (!version) refuse("UNAVAILABLE");
        schemaRequests.push({ categoryId, version, requestRevision: ++sequence });
      },
      startImport() {
        const sessionId = id();
        imports.set(sessionId, {
          phase: "COLLECTING",
          nextPage: 0,
          digests: [],
          items: [],
          snapshot: null,
          verification: null,
        });
        return sessionId;
      },
      freezeImport(sessionId) {
        const session = imports.get(sessionId);
        if (session.phase !== "REVIEW") refuse("CONFLICT");
        Object.assign(session, { phase: "VERIFYING", nextPage: 0 });
      },
      importSession: (sessionId) => structuredClone(imports.get(sessionId)),
      listing: (listingId) => structuredClone(listings.get(listingId)),
      command: (commandId) => view(commands.get(commandId)),
    },
  };
}
