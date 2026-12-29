import { createHash } from "node:crypto";

export const LEASE_MS = 300_000;
const UNSETTLED = new Set(["PENDING", "CLAIMED", "UNKNOWN"]);
const ERROR_CODES = new Set([
  "INVALID_FIELD",
  "UNSUPPORTED",
  "RATE_LIMITED",
  "REJECTED",
  "UNAVAILABLE",
]);
const CONTRACT = {
  PUBLISH: [1, 2],
  UPDATE_CONTENT: [1],
  UPDATE_PRICE: [2],
  UPDATE_STOCK: [3],
  END: [1],
};

export class CmssyRefusal extends Error {
  name = "CmssyRefusal";
  constructor(code, why) {
    super("Cmssy refused: " + code + (why ? ". " + why : ""));
    this.code = code;
  }
}

const refuse = (code, why) => {
  throw new CmssyRefusal(code, why);
};
const digest = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const hex = (prefix, n) => prefix + n.toString(16).padStart(23, "0");
const copy = (value) => (value == null ? null : structuredClone(value));
const iso = (value) => new Date(value).toISOString();

function fieldsOf(listing) {
  return {
    categoryId: listing.categoryId,
    schemaDigest: digest(["schema", listing.categoryId]),
    schemaVersion: listing.schemaVersion,
    clearFields: [],
    values: copy(listing.values),
    content: {
      contractVersion: 1,
      contentRevision: digest(["content", listing.title, listing.sku]),
      locale: "en",
      title: listing.title,
      description: null,
      media: [],
      attributes: listing.sku ? [{ key: "sku", value: listing.sku }] : [],
    },
  };
}

function reportHash(report) {
  const observed = (value, keys) =>
    value == null
      ? null
      : Object.fromEntries(
          keys.map((key) => [key, key === "observedAt" ? iso(value[key]) : value[key]]),
        );
  return digest([
    report.outcome,
    report.namespace ?? null,
    report.externalOfferId ?? null,
    report.offerCreatedAt ?? null,
    report.errorCode ?? null,
    report.field ?? null,
    report.retryAfterSeconds ?? null,
    observed(report.observedPrice, ["amountMinor", "currency", "observedAt"]),
    observed(report.observedStock, ["quantity", "observedAt", "sourceVersion"]),
  ]);
}

export function createCmssyModel({ clock }) {
  const now = () => clock().getTime();
  const integrations = new Map();
  const actor = (workspaceId, integrationId) =>
    integrations.get(workspaceId + "/" + integrationId);
  const workspaces = new Map();
  const effects = [];

  function workspace(workspaceId) {
    if (!workspaces.has(workspaceId))
      workspaces.set(workspaceId, {
        sequence: 0,
        accounts: new Map(),
        listings: new Map(),
        commands: new Map(),
        sales: new Map(),
        inventory: new Map(),
      });
    return workspaces.get(workspaceId);
  }
  const record = (workspaceId, kind, detail) =>
    effects.push({ workspaceId, kind, at: iso(now()), ...detail });

  const expired = (c) => c.status === "CLAIMED" && c.leaseUntil <= now();
  const view = (c) => ({
    commandId: c.commandId,
    accountId: c.accountId,
    listingId: c.listingId,
    operation: c.operation,
    contractVersion: c.contractVersion,
    assignmentRevision: c.assignmentRevision,
    listingRevision: c.listingRevision,
    status: expired(c) ? "UNKNOWN" : c.status,
    attempt: c.attempt,
    error: copy(c.error),
    leaseUntil: c.leaseUntil === null ? null : iso(c.leaseUntil),
    retryAfter: c.retryAfter === null ? null : iso(c.retryAfter),
  });
  const binding = (listing, at = now()) =>
    listing.bindings.find(
      (b) => b.validFrom <= at && (b.validTo === null || at < b.validTo),
    ) ?? null;

  function connect({ workspaceId, integrationId }) {
    const ws = workspace(workspaceId);

    function account(accountId, scopes, assignmentRevision) {
      const integration = actor(workspaceId, integrationId);
      const row = ws.accounts.get(accountId);
      if (
        !integration?.enabled ||
        row?.integrationId !== integrationId ||
        ![scopes].flat().some((scope) => integration.scopes.has(scope))
      )
        refuse("FORBIDDEN");
      if (assignmentRevision !== undefined && row.assignmentRevision !== assignmentRevision)
        refuse("FORBIDDEN");
      return row;
    }
    function owned(input) {
      account(input.accountId, "listings:commands", input.assignmentRevision);
      const c = ws.commands.get(input.commandId);
      if (
        !c ||
        c.accountId !== input.accountId ||
        c.integrationId !== integrationId ||
        c.assignmentRevision !== input.assignmentRevision
      )
        refuse("FORBIDDEN");
      if (input.contractVersion !== c.contractVersion) refuse("UNSUPPORTED_VERSION");
      if (input.listingRevision !== c.listingRevision) refuse("STALE_REVISION");
      return c;
    }
    function capabilities(row) {
      const declared = row.declaration;
      return {
        contractVersion: 1,
        priceContractVersion: declared?.priceContractVersion ?? null,
        stockContractVersion: declared?.stockContractVersion ?? null,
        assignmentRevision: row.assignmentRevision,
        declarationRevision: declared?.revision ?? 0,
        status: !declared ? "MISSING" : declared.operations.length ? "READY" : "WITHDRAWN",
        operations: copy(declared?.operations ?? []),
      };
    }

    function settle(c, status, patch) {
      Object.assign(c, { status, ...patch });
      record(workspaceId, "COMMAND_" + status, {
        commandId: c.commandId,
        listingId: c.listingId,
        operation: c.operation,
      });
      return view(c);
    }
    function succeed(c, report) {
      const listing = ws.listings.get(c.listingId);
      const at = now();
      const seen = report.observedStock ?? report.observedPrice;
      if (seen) {
        const seenAt = new Date(seen.observedAt).getTime();
        if (!(seenAt >= c.claimedAt && seenAt <= at)) refuse("INVALID_INPUT");
      }
      const bound = binding(listing);
      if (c.operation === "PUBLISH") {
        if (bound || !report.namespace || !report.externalOfferId)
          refuse(bound ? "CONFLICT" : "INVALID_INPUT");
        const raw = report.offerCreatedAt;
        const created = raw == null ? at : Date.parse(raw);
        const precision = 10 ** (3 - Math.min(3, raw?.match(/\.(\d+)/)?.[1]?.length ?? 0));
        if (!Number.isFinite(created) || created + precision <= c.claimedAt || created > at ||
            (raw != null && report.observedPrice && created > Date.parse(report.observedPrice.observedAt)))
          refuse("INVALID_INPUT");
        const validFrom = Math.max(created, c.claimedAt);
        for (const other of ws.listings.values()) {
          if (other.accountId !== listing.accountId) continue;
          if (other.bindings.some((b) =>
            b.namespace === report.namespace && b.externalOfferId === report.externalOfferId &&
            (b.validTo === null || b.validTo > validFrom))) refuse("CONFLICT");
        }
        listing.bindings.push({
          namespace: report.namespace,
          externalOfferId: report.externalOfferId,
          validFrom,
          validTo: null,
        });
      } else {
        if (
          !bound ||
          (report.namespace != null && report.namespace !== bound.namespace) ||
          (report.externalOfferId != null && report.externalOfferId !== bound.externalOfferId)
        )
          refuse("CONFLICT");
        if (c.operation === "END") {
          bound.validTo = at;
          listing.channel = null;
        }
      }
      if (report.observedPrice)
        listing.price = {
          amountMinor: report.observedPrice.amountMinor,
          currency: report.observedPrice.currency,
          conflict:
            listing.price?.conflict === true ||
            report.observedPrice.amountMinor !== c.payload.price.amountMinor ||
            report.observedPrice.currency !== c.payload.price.currency,
        };
      if (report.observedStock) {
        const sent = c.payload.stock;
        if (
          report.observedStock.sourceVersion === sent.sourceVersion &&
          report.observedStock.quantity !== sent.expectedQuantity
        )
          refuse("INVALID_INPUT");
        listing.channel = {
          quantity: report.observedStock.quantity,
          sourceVersion: report.observedStock.sourceVersion,
          confirmedAt: new Date(report.observedStock.observedAt).getTime(),
          reconciledThrough: null,
        };
      }
      return settle(c, "SUCCEEDED", {});
    }

    const listings = {
      async effectiveCapabilities({ accountId }) {
        return capabilities(account(accountId, ["listings:read", "listings:schema"]));
      },
      async announceCapabilities(input) {
        if (typeof input?.accountId !== "string")
          refuse(
            "BAD_USER_INPUT",
            "announceCapabilities of @cmssy/core takes the input itself, not { input }",
          );
        const row = account(input.accountId, "listings:schema");
        if (row.assignmentRevision !== input.assignmentRevision) refuse("STALE_ASSIGNMENT");
        const next = {
          operations: copy(input.operations),
          priceContractVersion: input.priceContractVersion ?? null,
          stockContractVersion: input.stockContractVersion ?? null,
        };
        const revision = row.declaration?.revision ?? 0;
        const same =
          row.declaration &&
          digest({ ...row.declaration, revision: 0 }) === digest({ ...next, revision: 0 });
        if (!same || ![revision, revision - 1].includes(input.expectedRevision)) {
          if (input.expectedRevision !== revision) refuse("STALE_REVISION");
          row.declaration = { ...next, revision: revision + 1 };
          record(workspaceId, "CAPABILITIES", { accountId: input.accountId });
        }
        return capabilities(row);
      },
      async schemaRequests({ accountId }) {
        const row = account(accountId, "listings:schema");
        return {
          items: [],
          nextCursor: null,
          generation: 1,
          assignmentRevision: row.assignmentRevision,
        };
      },
      async reportCategories({ accountId, assignmentRevision, page }) {
        const row = account(accountId, "listings:schema");
        if (row.assignmentRevision !== assignmentRevision) refuse("STALE_ASSIGNMENT");
        return { generation: 1, page: page.page, complete: page.last === true };
      },
      async reportSchema({ accountId, version }) {
        account(accountId, "listings:schema");
        return { version, digest: null, conflict: false };
      },
      async submitImportPage() {
        return refuse("FORBIDDEN");
      },
      async openCommands({ accountId, first = 20, after = null }) {
        const row = account(accountId, "listings:commands");
        const rows = [...ws.commands.values()]
          .filter(
            (c) =>
              c.accountId === accountId &&
              c.integrationId === integrationId &&
              c.assignmentRevision === row.assignmentRevision &&
              UNSETTLED.has(c.status) &&
              c.blockedBy === null &&
              (after === null || c.commandId > after),
          )
          .sort((a, b) => a.commandId.localeCompare(b.commandId));
        return {
          items: rows.slice(0, first).map(view),
          nextCursor: rows.length > first ? rows[first - 1].commandId : null,
        };
      },
      async command({ accountId, commandId }) {
        const row = account(accountId, "listings:commands");
        const c = ws.commands.get(commandId);
        if (
          !c ||
          c.accountId !== accountId ||
          c.integrationId !== integrationId ||
          c.assignmentRevision !== row.assignmentRevision
        )
          refuse("FORBIDDEN");
        return view(c);
      },
      async claimCommand(input) {
        const c = owned(input);
        const declaration = ws.accounts.get(c.accountId).declaration;
        if (
          !declaration?.operations.some(
            ({ operation, kinds }) => operation === c.operation && kinds.includes("SIMPLE"),
          ) ||
          (c.contractVersion === 2 && declaration.priceContractVersion !== 2) ||
          (c.contractVersion === 3 && declaration.stockContractVersion !== 3)
        )
          refuse("UNSUPPORTED_CAPABILITY");
        if (
          c.status !== "PENDING" ||
          c.blockedBy !== null ||
          (c.retryAfter !== null && c.retryAfter > now())
        )
          refuse("CONFLICT");
        if (
          ["PUBLISH", "UPDATE_CONTENT"].includes(c.operation) &&
          !actor(workspaceId, integrationId).scopes.has("catalog:content")
        )
          refuse("FORBIDDEN");
        const listing = ws.listings.get(c.listingId);
        const bound = binding(listing);
        if (c.operation === "PUBLISH" ? bound : !bound) refuse("CONFLICT");
        const leaseToken = digest([workspaceId, c.commandId, c.attempt, now()]);
        Object.assign(c, {
          status: "CLAIMED",
          claimedAt: now(),
          attempt: c.attempt + 1,
          leaseHash: digest(leaseToken),
          leaseUntil: now() + LEASE_MS,
        });
        record(workspaceId, "COMMAND_CLAIMED", {
          commandId: c.commandId,
          listingId: c.listingId,
          operation: c.operation,
        });
        const offer = bound && {
          namespace: bound.namespace,
          externalOfferId: bound.externalOfferId,
        };
        return {
          command: view(c),
          leaseToken,
          payload: c.unusable
            ? { usable: false, reason: c.unusable }
            : {
                usable: true,
                operation: c.operation,
                contractVersion: c.contractVersion,
                ...(offer && { offer }),
                ...copy(c.payload),
              },
        };
      },
      async reportCommand(input) {
        const c = owned(input);
        if (c.leaseHash !== digest(input.leaseToken)) refuse("FORBIDDEN");
        const { outcome } = input;
        const succeeded = outcome === "SUCCEEDED";
        if (input.offerCreatedAt != null && (!succeeded || c.operation !== "PUBLISH")) refuse("INVALID_INPUT");
        const rejected = outcome === "REJECTED";
        if (
          !["SUCCEEDED", "REJECTED", "UNKNOWN"].includes(outcome) ||
          (input.observedStock != null) !== (succeeded && c.contractVersion === 3) ||
          (input.observedPrice != null) !== (succeeded && c.contractVersion === 2) ||
          (!succeeded && (input.namespace != null || input.externalOfferId != null)) ||
          (!rejected &&
            (input.errorCode != null ||
              input.field != null ||
              input.retryAfterSeconds != null)) ||
          (input.errorCode != null && !ERROR_CODES.has(input.errorCode)) ||
          (input.field != null && input.errorCode !== "INVALID_FIELD") ||
          (input.retryAfterSeconds != null && input.errorCode !== "RATE_LIMITED")
        )
          refuse("INVALID_INPUT");
        const hash = reportHash(input);
        if (c.reportHash) {
          if (c.reportHash !== hash) refuse("IDEMPOTENCY_CONFLICT");
          return view(c);
        }
        if (c.status !== "CLAIMED" || c.leaseUntil <= now()) refuse("CONFLICT");
        if (outcome === "UNKNOWN") return settle(c, "UNKNOWN", { reportHash: hash });
        if (rejected)
          return settle(c, "REJECTED", {
            reportHash: hash,
            error: {
              code: input.errorCode ?? "REJECTED",
              field: input.field ?? null,
            },
            retryAfter: input.retryAfterSeconds
              ? now() + 1000 * input.retryAfterSeconds
              : null,
          });
        const done = succeed(c, input);
        c.reportHash = hash;
        return done;
      },
      async observeStock(input) {
        const row = account(input.accountId, "listings:commands", input.assignmentRevision);
        if (row.declaration?.stockContractVersion !== 3) refuse("UNSUPPORTED_CAPABILITY");
        const listing = ws.listings.get(input.listingId);
        if (!listing || listing.accountId !== input.accountId) refuse("FORBIDDEN");
        const seen = input.observedStock;
        const seenAt = new Date(seen.observedAt).getTime();
        const bound = binding(listing);
        if (
          !bound ||
          bound.validFrom > seenAt ||
          bound.namespace !== input.namespace ||
          bound.externalOfferId !== input.externalOfferId
        )
          refuse("CONFLICT");
        const proof =
          input.salesReconciledThrough == null
            ? null
            : Date.parse(input.salesReconciledThrough);
        if (!(seenAt <= now()) || !(proof === null || proof <= now())) refuse("INVALID_INPUT");
        if (now() - seenAt > 15 * 60_000) refuse("STALE_REVISION");
        if (
          [...ws.commands.values()].some(
            (c) =>
              c.listingId === input.listingId &&
              UNSETTLED.has(c.status) &&
              c.status !== "PENDING",
          )
        )
          refuse("CONFLICT");
        const known = listing.channel;
        const repeated = known?.sourceVersion === seen.sourceVersion;
        if (
          known &&
          (seenAt < known.confirmedAt || (!repeated && seenAt === known.confirmedAt))
        )
          refuse("STALE_REVISION");
        if (
          proof !== null &&
          known?.reconciledThrough != null &&
          proof < known.reconciledThrough
        )
          refuse("STALE_REVISION");
        if (known?.sourceVersion === seen.sourceVersion && known.quantity !== seen.quantity)
          refuse("CONFLICT");
        listing.channel = {
          quantity: seen.quantity,
          sourceVersion: seen.sourceVersion,
          confirmedAt: seenAt,
          reconciledThrough: proof ?? (repeated ? known.reconciledThrough : null),
        };
        record(workspaceId, "STOCK_OBSERVED", {
          listingId: input.listingId,
          quantity: seen.quantity,
        });
        return true;
      },
    };

    function attribute(accountId, line, { soldAt, soldAtPrecision }) {
      if (!line.offer) return { status: "MISSING_ID", listingId: null };
      const at = new Date(soldAt).getTime();
      const second = soldAtPrecision === "SECOND";
      const from = second ? Math.floor(at / 1000) * 1000 : at;
      const through = second ? from + 999 : from;
      if ((!second && soldAtPrecision !== "MILLISECOND") || !(through <= now()))
        return { status: "UNCERTAIN_TIME", listingId: null };
      let listing;
      for (const candidate of ws.listings.values()) {
        if (candidate.accountId !== accountId) continue;
        for (const row of candidate.bindings) {
          if (
            row.namespace !== line.offer.namespace ||
            row.externalOfferId !== line.offer.externalOfferId ||
            row.validFrom > through ||
            (row.validTo ?? Infinity) <= from
          )
            continue;
          if (listing || row.validFrom > from || (row.validTo ?? Infinity) <= through)
            return { status: "AMBIGUOUS", listingId: null };
          listing = candidate;
        }
      }
      if (!listing) return { status: "UNBOUND", listingId: null };
      return line.offer.listingId && line.offer.listingId !== listing.listingId
        ? { status: "CONFLICT", listingId: null }
        : { status: "MATCHED", listingId: listing.listingId };
    }
    function saleAccount(source) {
      const integration = actor(workspaceId, integrationId);
      const found = [...ws.accounts.entries()].find(
        ([, row]) =>
          row.marketplace === source?.marketplace && row.account === source?.account,
      );
      if (
        !integration?.enabled ||
        !integration.scopes.has("sales:import") ||
        found?.[1].integrationId !== integrationId
      )
        refuse("FORBIDDEN");
      return found[0];
    }
    const saleView = (sale, offerSource) => ({
      saleId: sale.saleId,
      marketplace: sale.source.marketplace,
      account: sale.source.account,
      status: sale.status,
      orderId: sale.orderId,
      blocked: false,
      lines: sale.lines.map((line) => ({
        lineId: line.lineId,
        sku: line.sku,
        quantity: line.quantity,
        ...(offerSource && { offerSource: { status: line.status } }),
      })),
    });
    const saleKey = (source, saleId) =>
      JSON.stringify([source?.marketplace, source?.account, saleId]);

    const sales = {
      async check(document) {
        return { accountId: saleAccount(document.source), hash: digest(document) };
      },
      async import({ document, stock, offerSource = false }) {
        const accountId = saleAccount(document.source);
        if (stock?.mode !== "LOCAL") refuse("INVALID_INPUT");
        const key = saleKey(document.source, document.saleId);
        const hash = digest(document);
        const known = ws.sales.get(key);
        if (known) {
          if (known.hash !== hash) refuse("IDEMPOTENCY_CONFLICT");
          return saleView(known, offerSource);
        }
        const lines = document.lines.map((line) => {
          const { status, listingId } = attribute(accountId, line, document);
          return {
            lineId: line.id,
            sku: line.sku ?? null,
            quantity: line.quantity,
            offer: copy(line.offer),
            status,
            listingId,
          };
        });
        const required = new Map();
        for (const { sku, quantity } of lines) {
          if (!Number.isSafeInteger(quantity) || quantity <= 0) refuse("INVALID_INPUT");
          required.set(sku, (required.get(sku) ?? 0) + quantity);
        }
        const mapped = [...required].every(([sku]) => sku && ws.inventory.has(sku));
        if (
          mapped &&
          [...required].some(([sku, quantity]) => ws.inventory.get(sku) < quantity)
        )
          refuse("CONFLICT");
        const sale = {
          saleId: document.saleId,
          source: copy(document.source),
          soldAt: iso(document.soldAt),
          hash,
          status: mapped ? "IMPORTED" : "NEEDS_MAPPING",
          orderId: mapped ? hex("d", ++ws.sequence) : null,
          lines,
        };
        ws.sales.set(key, sale);
        record(workspaceId, "SALE_STORED", {
          saleId: sale.saleId,
          status: sale.status,
        });
        if (mapped)
          for (const line of lines) {
            ws.inventory.set(line.sku, ws.inventory.get(line.sku) - line.quantity);
            record(workspaceId, "STOCK_DRAWN", {
              saleId: sale.saleId,
              listingId: line.listingId,
              quantity: line.quantity,
            });
          }
        return saleView(sale, offerSource);
      },
      async result({ source, saleId, offerSource = false }) {
        saleAccount(source);
        const sale = ws.sales.get(saleKey(source, saleId));
        return sale ? saleView(sale, offerSource) : null;
      },
    };

    return { listings, sales };
  }

  const operator = {
    integration({ workspaceId, integrationId, scopes }) {
      if (actor(workspaceId, integrationId)) return;
      integrations.set(workspaceId + "/" + integrationId, {
        enabled: true,
        scopes: new Set(scopes),
      });
    },
    assign({ workspaceId, accountId, integrationId, marketplace, account }) {
      const ws = workspace(workspaceId);
      const before = ws.accounts.get(accountId);
      ws.accounts.set(accountId, {
        marketplace: marketplace ?? before?.marketplace,
        account: account ?? before?.account,
        integrationId,
        assignmentRevision: (before?.assignmentRevision ?? 0) + 1,
        declaration: null,
      });
      return ws.accounts.get(accountId).assignmentRevision;
    },
    revoke({ workspaceId, integrationId, scope }) {
      actor(workspaceId, integrationId).scopes.delete(scope);
    },
    listing({ workspaceId, accountId, title, sku, available, category }) {
      const ws = workspace(workspaceId);
      const listingId = hex("a", ++ws.sequence);
      if (sku && !ws.inventory.has(sku)) ws.inventory.set(sku, available);
      ws.listings.set(listingId, {
        listingId,
        accountId,
        title,
        sku,
        categoryId: category.categoryId,
        schemaVersion: category.schemaVersion,
        values: copy(category.values),
        listingRevision: 0,
        price: null,
        channel: null,
        bindings: [],
      });
      return listingId;
    },
    submit({ workspaceId, listingId, operation, price, quantity, unusable }) {
      const ws = workspace(workspaceId);
      const listing = ws.listings.get(listingId);
      const row = ws.accounts.get(listing.accountId);
      if (operation === "UPDATE_STOCK") {
        const channel = listing.channel;
        if (
          !channel ||
          now() - channel.confirmedAt > 15 * 60_000 ||
          (quantity > channel.quantity &&
            (channel.reconciledThrough === null ||
              channel.reconciledThrough < channel.confirmedAt))
        )
          refuse("UNAVAILABLE");
      }
      const contractVersion =
        operation === "PUBLISH" ? (price ? 2 : 1) : CONTRACT[operation][0];
      const approved = price && {
        amountMinor: price.amountMinor,
        currency: price.currency,
        priceRevision: digest(["price", price]),
        taxRate: 23,
        observed: listing.price && {
          amountMinor: listing.price.amountMinor,
          currency: listing.price.currency,
        },
      };
      const payload = {
        PUBLISH: () => ({
          fields: fieldsOf(listing),
          ...(approved && { price: approved }),
        }),
        UPDATE_CONTENT: () => ({ fields: fieldsOf(listing) }),
        UPDATE_PRICE: () => ({ price: approved }),
        UPDATE_STOCK: () => ({
          stock: {
            quantity,
            stockRevision: digest(["stock", listingId, quantity]),
            epoch: 0,
            expectedQuantity: listing.channel.quantity,
            sourceVersion: listing.channel.sourceVersion,
          },
        }),
        END: () => ({}),
      }[operation]();
      const commandId = hex("c", ++ws.sequence);
      listing.listingRevision += 1;
      ws.commands.set(commandId, {
        commandId,
        accountId: listing.accountId,
        listingId,
        integrationId: row.integrationId,
        operation,
        contractVersion,
        assignmentRevision: row.assignmentRevision,
        listingRevision: listing.listingRevision,
        status: "PENDING",
        attempt: 0,
        error: null,
        leaseUntil: null,
        retryAfter: null,
        claimedAt: null,
        leaseHash: null,
        reportHash: null,
        blockedBy: null,
        payload,
        unusable: unusable ?? null,
      });
      return commandId;
    },
    reconcile({ workspaceId, commandId, applied }) {
      const c = workspace(workspaceId).commands.get(commandId);
      const open =
        expired(c) || c.status === "UNKNOWN" || (!applied && c.status === "PENDING");
      if (!open) refuse("CONFLICT");
      c.status = applied ? "SUCCEEDED" : "REJECTED";
      c.error = applied ? null : { code: "NOT_APPLIED", field: null };
      record(workspaceId, "COMMAND_RECONCILED", { commandId, applied });
    },
  };

  const read = {
    command(workspaceId, commandId) {
      return view(workspace(workspaceId).commands.get(commandId));
    },
    listing(workspaceId, listingId) {
      const listing = workspace(workspaceId).listings.get(listingId);
      return copy({
        available: workspace(workspaceId).inventory.get(listing.sku),
        price: listing.price,
        channel: listing.channel,
        offer: binding(listing),
        bindings: listing.bindings,
      });
    },
    sale(workspaceId, source, saleId) {
      return copy(
        workspace(workspaceId).sales.get(
          JSON.stringify([source.marketplace, source.account, saleId]),
        ),
      );
    },
    effects(workspaceId, kind) {
      return effects.filter(
        (effect) => effect.workspaceId === workspaceId && effect.kind === kind,
      );
    },
  };

  return { connect, operator, read };
}
