import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LEASE_MS } from "./cmssy-model.mjs";
import { lostAnswer, once, openWorld, ProcessKilled } from "./world.mjs";

const PRICE = { amountMinor: 4900, currency: "PLN" };
const SDK_SHAPE =
  "Cmssy answers here as @cmssy/core does: a claim carries the decoded payload { usable, operation, contractVersion, fields, offer, price, stock }, announceCapabilities takes the input itself, and a sale line has offerSource only when asked with offerSource: true.";
const ADAPTER = ["createConnector", "openJournal", "openProvider", "readConfig"];

const quietly = (promise) => promise.catch(() => {});

function queuePublish(shop, sku) {
  const listingId = shop.list({ sku });
  return { listingId, commandId: shop.submit(listingId, "PUBLISH", { price: PRICE }) };
}

async function publish(shop, run, sku) {
  const { listingId, commandId } = queuePublish(shop, sku);
  await run.sync();
  const { status, error } = shop.command(commandId);
  assert.equal(
    status,
    "SUCCEEDED",
    `Setup: publishing ${sku} ended ${status} ${error?.code ?? ""}. ${SDK_SHAPE}`,
  );
  return { listingId, offerId: shop.listing(listingId).offer.externalOfferId };
}

async function setQuantity(shop, run, { listingId, offerId }, quantity) {
  await run.observeStock({ listingId, externalOfferId: offerId });
  const commandId = shop.submit(listingId, "UPDATE_STOCK", { quantity });
  await run.sync();
  const { status, error } = shop.command(commandId);
  assert.equal(
    status,
    "SUCCEEDED",
    `Setup: setting ${quantity} units on ${offerId} ended ${status} ${error?.code ?? ""}. Cmssy takes a stock success only with a reading made after the claim.`,
  );
}

export function defineConformance(adapter) {
  const missing = ADAPTER.filter((name) => typeof adapter?.[name] !== "function");
  if (missing.length || !adapter.category)
    throw new TypeError(
      "The conformance adapter lacks " +
        [...missing, ...(adapter?.category ? [] : ["category"])].join(", "),
    );

  describe("channel connector conformance", () => {
    it("deduplicates an accepted create key at the provider", async (t) => {
      const shop = openWorld(adapter, t).tenant();
      let create;
      const run = shop.start({
        "marketplace.apply:before": (action) => { create = structuredClone(action); },
      });
      const { offerId } = await publish(shop, run, "REPEAT");
      const [{ key }] = shop.sent("marketplace.apply");
      assert.equal(create.type, "CREATE");
      const repeated = await shop.provider.apply(key, create);
      assert.equal(repeated.externalOfferId, offerId);
      assert.equal((await shop.provider.result(key)).externalOfferId, offerId);
      assert.deepEqual((await shop.offers()).map((o) => o.id), [offerId]);
    });

    it("refuses a stale PRICE without overwriting the seller's edit", async (t) => {
      const shop = openWorld(adapter, t).tenant();
      let update;
      const run = shop.start({
        "marketplace.apply:before": (action) => {
          if (action.type === "PRICE") update = structuredClone(action);
        },
      });
      const { listingId, offerId } = await publish(shop, run, "REPRICE");
      const commandId = shop.submit(listingId, "UPDATE_PRICE", {
        price: { amountMinor: 5200, currency: "PLN" },
      });
      await shop.provider.apply("seller-edit", {
        type: "PRICE",
        offerId,
        price: { amountMinor: 5100, currency: "PLN" },
      });

      const result = await run.sync();
      assert.deepEqual(
        update,
        {
          type: "PRICE",
          offerId,
          observed: { amountMinor: 4900, currency: "PLN" },
          price: { amountMinor: 5200, currency: "PLN" },
        },
        "The provider needs the observation from approval, even after the seller changed the price.",
      );
      assert.deepEqual(
        (await shop.provider.offer(offerId)).price,
        { amountMinor: 5100, currency: "PLN" },
        "The seller's edit must survive a command approved against an older price.",
      );
      assert.deepEqual(
        [result.commands, result.needsOperator],
        [
          [{ commandId, operation: "UPDATE_PRICE", state: "DONE", outcome: "REJECTED", reason: "PRICE_CONFLICT" }],
          [],
        ],
        "A known conflict must settle as a rejection without operator reconciliation.",
      );
      assert.deepEqual(
        await shop.effects(),
        {
          attempts: ["CREATE", "PRICE"],
          marketplace: { CREATE: 1 },
          cmssy: { claimed: 2, succeeded: 1, rejected: 1 },
        },
        "The provider must not record a successful price write for a stale command.",
      );
    });

    it("requires a fresh quantity reading after ending and republishing", async (t) => {
      const world = openWorld(adapter, t);
      const shop = world.tenant();
      const run = shop.start();
      const { listingId, offerId } = await publish(shop, run, "RETURN");
      await run.observeStock({ listingId, externalOfferId: offerId });
      world.advance(1000);
      shop.submit(listingId, "END");
      await run.sync();
      world.advance(1000);
      shop.submit(listingId, "PUBLISH", { price: PRICE });
      await run.sync();
      const next = shop.listing(listingId).offer.externalOfferId;
      assert.notEqual(next, offerId);
      assert.throws(() => shop.submit(listingId, "UPDATE_STOCK", { quantity: 4 }), { code: "UNAVAILABLE" });
      await setQuantity(shop, run, { listingId, offerId: next }, 4);
    });

    it("keeps revoked access when a second seller shares the integration", async (t) => {
      const world = openWorld(adapter, t);
      const shop = world.tenant();
      shop.revoke("catalog:content");
      world.tenant({ account: 2, registeredAs: "other-seller" });
      const { commandId } = queuePublish(shop, "DENIED");
      const summary = await shop.start().sync();
      assert.equal(summary.commands[0].reason, "FORBIDDEN");
      assert.equal(shop.command(commandId).status, "PENDING");
      assert.deepEqual(await shop.offers(), []);
    });

    it("a restarted connector fences off a suspended run", async (t) => {
      const world = openWorld(adapter, t);
      const shop = world.tenant();
      const { commandId } = queuePublish(shop, "STOP");
      let replacement;
      const run = shop.start({
        "marketplace.apply:before": async () => {
          world.advance(LEASE_MS);
          replacement = await shop.start().sync();
        },
      });
      await assert.rejects(run.sync(), ProcessKilled);
      assert.deepEqual(replacement.needsOperator, [commandId]);
      assert.deepEqual(await shop.offers(), []);
    });

    for (const [name, fault, observed] of [
      [
        "the process is killed",
        (_, run) => run.kill(),
        { amountMinor: 5050, currency: "PLN" },
      ],
      [
        "the answer is lost",
        () => {
          throw lostAnswer();
        },
        { amountMinor: 4900, currency: "EUR" },
      ],
    ])
      it(`creates one offer and settles it once when ${name} right after the marketplace accepted the write`, async (t) => {
        const shop = openWorld(adapter, t).tenant();
        const { listingId } = queuePublish(shop, "MUG-1");

        const run = shop.start({
          "marketplace.apply:after": once(async (action, run, result) => {
            await shop.provider.apply("seller-edit", {
              type: "PRICE",
              offerId: result.externalOfferId,
              price: { ...observed },
            });
            fault(action, run);
          }),
        });
        await quietly(run.sync());
        await shop.start().sync();

        const offers = await shop.offers();
        assert.equal(
          offers.length,
          1,
          `The marketplace holds ${offers.length} offers for one PUBLISH. After an unknown outcome the connector has to read the marketplace by the request key instead of sending the write again.`,
        );
        assert.deepEqual(
          await shop.effects(),
          {
            attempts: ["CREATE"],
            marketplace: { CREATE: 1 },
            cmssy: { claimed: 1, succeeded: 1 },
          },
          `The write and its settlement must each happen once, with the lease of the first claim. ${SDK_SHAPE}`,
        );
        assert.deepEqual(
          shop.sent("marketplace.result"),
          [shop.sent("marketplace.apply")[0].key],
          "After an uncertain write the exact request key is the only safe way to recover its result.",
        );
        const { offer, price } = shop.listing(listingId);
        assert.deepEqual(
          { externalOfferId: offer?.externalOfferId, namespace: offer?.namespace, price },
          {
            externalOfferId: offers[0].id,
            namespace: shop.namespace,
            price: { ...observed, conflict: true },
          },
          "Cmssy must hold the offer the marketplace created and the price read back from it.",
        );
      });

    it("repeats a report whose answer was lost word for word, so Cmssy settles it once", async (t) => {
      const world = openWorld(adapter, t);
      const shop = world.tenant();
      const lose = once(() => {
        throw lostAnswer();
      });
      const run = shop.start({
        "cmssy.reportCommand:after": (report) => report.observedStock && lose(),
      });
      const mug = await publish(shop, run, "MUG-1");
      await run.observeStock({ listingId: mug.listingId, externalOfferId: mug.offerId });
      const commandId = shop.submit(mug.listingId, "UPDATE_STOCK", { quantity: 7 });

      await quietly(run.sync());
      world.advance(1000);
      await run.sync();

      const reports = shop
        .sent("cmssy.reportCommand")
        .filter((report) => report.commandId === commandId);
      assert.equal(
        reports.length,
        2,
        `Cmssy received ${reports.length} reports for the stock command: one whose answer was lost and one repeat were expected.`,
      );
      assert.deepEqual(
        reports[1],
        reports[0],
        "The repeat differs from the first report. Cmssy stores the first one and answers a different one with IDEMPOTENCY_CONFLICT, so the reading has to be kept, not taken again.",
      );
      const seen = await shop.provider.offer(mug.offerId);
      const { quantity, sourceVersion } = shop.listing(mug.listingId).channel;
      assert.deepEqual(
        { quantity, sourceVersion },
        { quantity: 7, sourceVersion: seen.version },
        "Cmssy must hold the quantity and the version the marketplace shows after the write, not the ones from the request.",
      );
      assert.deepEqual(
        await shop.effects(),
        {
          attempts: ["CREATE", "QUANTITY"],
          marketplace: { CREATE: 1, QUANTITY: 1 },
          cmssy: { claimed: 2, succeeded: 2 },
        },
        "A lost answer to a report must not cause a second quantity write or a second claim.",
      );
    });

    for (const reason of ["UNSUPPORTED_VERSION", "UNSUPPORTED_OPERATION", "INVALID_PAYLOAD"])
      it(`rejects a claimed command whose payload is ${reason} and leaves the marketplace alone`, async (t) => {
        const shop = openWorld(adapter, t).tenant();
        const listingId = shop.list({ sku: "MUG-1" });
        const commandId = shop.submit(listingId, "PUBLISH", {
          price: PRICE,
          unusable: reason,
        });

        await shop.start().sync();

        assert.deepEqual(
          await shop.effects(),
          { attempts: [], marketplace: {}, cmssy: { claimed: 1, rejected: 1 } },
          `A payload with usable: false must reach no marketplace write. Its lease is still the connector's, so the command is reported REJECTED instead of being left to expire.`,
        );
        assert.equal((await shop.offers()).length, 0);
        assert.equal(shop.command(commandId).status, "REJECTED");
        assert.equal(shop.command(commandId).error.code, "UNSUPPORTED");
      });

    it("writes nothing for a command Cmssy settled between the scan and the claim, and goes on with the next one", async (t) => {
      const shop = openWorld(adapter, t).tenant();
      const gone = queuePublish(shop, "MUG-1");
      const kept = queuePublish(shop, "MUG-2");
      const run = shop.start({
        "cmssy.claimCommand:before": (claim) => {
          if (
            claim.commandId === gone.commandId &&
            shop.command(gone.commandId).status === "PENDING"
          )
            shop.reconcile(gone.commandId, false);
        },
      });

      await run.sync();

      assert.deepEqual(
        await shop.effects(),
        {
          attempts: ["CREATE"],
          marketplace: { CREATE: 1 },
          cmssy: { claimed: 1, succeeded: 1 },
        },
        "A claim Cmssy refuses gives no right to write, and it must not stop the commands behind it.",
      );
      const offers = await shop.offers();
      assert.deepEqual(
        offers.map((offer) => offer.id),
        [shop.listing(kept.listingId).offer?.externalOfferId],
        "The only offer on the marketplace must belong to the command that was still open.",
      );
      assert.equal(shop.listing(gone.listingId).offer, null);
    });

    it("works under the new assignment revision after the account is reassigned", async (t) => {
      const shop = openWorld(adapter, t).tenant();
      const run = shop.start();
      await publish(shop, run, "MUG-1");

      const revision = shop.reassign();
      const next = queuePublish(shop, "MUG-2");
      await run.sync();

      assert.equal(revision, 2);
      assert.deepEqual(
        shop.sent("cmssy.announceCapabilities").map((input) => input.assignmentRevision),
        [1, 2],
        "The old capability declaration no longer authorizes any operation after reassignment.",
      );
      assert.equal(
        shop.command(next.commandId).status,
        "SUCCEEDED",
        "After a reassignment Cmssy forgets the declaration and refuses the old revision. The connector has to read the revision again, announce again and claim with the new one.",
      );
      assert.deepEqual(
        shop
          .sent("cmssy.claimCommand")
          .filter((claim) => claim.commandId === next.commandId)
          .map((claim) => claim.assignmentRevision),
        [2],
      );
      assert.deepEqual(await shop.effects(), {
        attempts: ["CREATE", "CREATE"],
        marketplace: { CREATE: 2 },
        cmssy: { claimed: 2, succeeded: 2 },
      });
    });

    for (const [name, lose, status] of [
      ["the account is reassigned", (shop) => shop.reassign(), "CLAIMED"],
      ["the commands scope is revoked", (shop) => shop.revoke("listings:commands"), "CLAIMED"],
      ["the lease runs out", (_, world) => world.advance(LEASE_MS), "UNKNOWN"],
    ])
      it(`keeps one offer, claims no success and names the command for an operator when ${name} during the marketplace write`, async (t) => {
        const world = openWorld(adapter, t);
        const shop = world.tenant();
        const { listingId, commandId } = queuePublish(shop, "MUG-1");

        const summary = await shop
          .start({ "marketplace.apply:after": once(() => lose(shop, world)) })
          .sync();
        await quietly(shop.start().sync());
        await quietly(shop.start().sync());

        assert.deepEqual(
          summary.needsOperator,
          [commandId],
          "Cmssy refused the report of a write that did happen. Only an operator can settle it, so the run has to name the command.",
        );
        assert.deepEqual(
          await shop.effects(),
          { attempts: ["CREATE"], marketplace: { CREATE: 1 }, cmssy: { claimed: 1 } },
          "A refused report must lead to no second write, no second claim and no success in Cmssy.",
        );
        assert.equal((await shop.offers()).length, 1);
        assert.equal(shop.sent("cmssy.claimCommand").length, 1);
        assert.equal(shop.command(commandId).status, status);
        assert.equal(shop.listing(listingId).offer, null);
      });

    for (const point of ["cmssy.claimCommand:after", "marketplace.apply:before"])
      it(`sends no write and claims nothing again once the lease ran out after a crash at ${point}`, async (t) => {
        const world = openWorld(adapter, t);
        const shop = world.tenant();
        const { commandId } = queuePublish(shop, "MUG-1");

        await quietly(shop.start({ [point]: (_, run) => run.kill() }).sync());
        world.advance(LEASE_MS);
        const summary = await shop.start().sync();
        await shop.start().sync();

        assert.deepEqual(
          await shop.effects(),
          { attempts: [], marketplace: {}, cmssy: { claimed: 1 } },
          "The lease is the only right to write. Once it ran out an operator may already have settled the command as not applied, so the write must never be sent.",
        );
        assert.equal((await shop.offers()).length, 0);
        assert.equal(
          shop.sent("cmssy.claimCommand").length,
          1,
          "Cmssy lists an expired claim as UNKNOWN among the open commands. It is not PENDING and must not be claimed again.",
        );
        assert.equal(shop.command(commandId).status, "UNKNOWN");
        assert.deepEqual(summary.needsOperator, [commandId]);
      });

    it("rechecks authorization before sending a claimed command on restart", async (t) => {
      const shop = openWorld(adapter, t).tenant();
      const { commandId } = queuePublish(shop, "MUG-1");
      const run = shop.start({
        "journal.put:after": (entry, process) => {
          if (entry.state === "CLAIMED") process.kill();
        },
      });
      await assert.rejects(run.sync(), ProcessKilled);
      shop.revoke("listings:commands");
      await quietly(shop.start().sync());

      assert.equal(shop.command(commandId).status, "CLAIMED");
      assert.deepEqual(
        await shop.effects(),
        { attempts: [], marketplace: {}, cmssy: { claimed: 1 } },
        "The lease has time left, but the connector no longer has the right to publish.",
      );
    });

    it("leaves a command stranded by a takeover to the operator while the new integration does only its own work", async (t) => {
      const world = openWorld(adapter, t);
      const old = world.tenant();
      const stranded = queuePublish(old, "MUG-1");
      let next;

      const summary = await old
        .start({
          "marketplace.apply:after": once(() => {
            next = world.tenant({ integration: 2, provider: old.provider });
          }),
        })
        .sync();
      const fresh = queuePublish(next, "MUG-2");
      await next.start().sync();
      await quietly(old.start().sync());

      assert.deepEqual(summary.needsOperator, [stranded.commandId]);
      assert.deepEqual(
        [await old.effects(), await next.effects()],
        [
          {
            attempts: ["CREATE"],
            marketplace: { CREATE: 1 },
            cmssy: { claimed: 2, succeeded: 1 },
          },
          {
            attempts: ["CREATE"],
            marketplace: { CREATE: 1 },
            cmssy: { claimed: 2, succeeded: 1 },
          },
        ],
        "Each integration writes once: the old one before it lost the account, the new one for its own command. Only the new command succeeds.",
      );
      assert.deepEqual(
        [old, next].map((shop) =>
          shop.sent("cmssy.claimCommand").map((claim) => claim.commandId),
        ),
        [[stranded.commandId], [fresh.commandId]],
        "Neither integration may claim the other's command.",
      );
      assert.equal((await old.offers()).length, 2);
      assert.equal(old.command(stranded.commandId).status, "CLAIMED");
      assert.equal(next.command(fresh.commandId).status, "SUCCEEDED");
    });

    it("attributes a late sale to the offer and the moment it was sold, and draws stock once per sale", async (t) => {
      const world = openWorld(adapter, t);
      const shop = world.tenant();
      const lose = once(() => {
        throw lostAnswer();
      });
      const run = shop.start({ "cmssy.sales.import:after": lose });
      const ended = await publish(shop, run, "MUG-1");
      const active = await publish(shop, run, "MUG-1");
      await setQuantity(shop, run, ended, 5);
      await setQuantity(shop, run, active, 5);

      world.advance(60_000);
      const early = await shop.provider.buy(ended.offerId, 2);
      world.advance(500);
      const end = shop.submit(ended.listingId, "END");
      await run.sync();
      world.advance(60_000);
      const late = await shop.provider.buy(active.offerId, 1);
      world.advance(1000);
      await quietly(run.importSale(early.id));
      await run.importSale(early.id);
      await run.importSale(early.id);
      await run.importSale(late.id);

      assert.equal(shop.command(end).status, "SUCCEEDED");
      assert.deepEqual(
        shop.sent("cmssy.sales.import").map(({ document }) => document.saleId),
        [early.id, late.id],
        "Replaying an import against a deduplicating API still sends a second write.",
      );
      assert.deepEqual(
        shop.sent("cmssy.sales.result"),
        [{ source: shop.source, saleId: early.id, offerSource: true }],
        "A lost sale response requires reading its result under the original seller and sale ID.",
      );
      assert.deepEqual(
        shop.sale(late.id).lines.map((line) => [line.status, line.listingId]),
        [["MATCHED", active.listingId]],
      );
      const stored = shop.sale(early.id);
      assert.equal(
        stored?.soldAt,
        "2026-03-02T09:01:00.000Z",
        "A sale carries the time the marketplace sold it. With the import time this sale would fall after the end of its offer and match nothing.",
      );
      assert.deepEqual(
        stored.lines.map((line) => [line.status, line.listingId, line.offer]),
        [
          [
            "MATCHED",
            ended.listingId,
            { namespace: shop.namespace, externalOfferId: ended.offerId },
          ],
        ],
        "Two offers share the SKU, so only the offer key and the sale time name the listing.",
      );
      assert.deepEqual(
        [shop.listing(ended.listingId).available, shop.listing(active.listingId).available],
        [7, 7],
        "Both listings draw from the same SKU. The two orders sold three units in total.",
      );
      assert.deepEqual(
        await shop.effects(),
        {
          attempts: ["CREATE", "CREATE", "QUANTITY", "QUANTITY", "STATE"],
          marketplace: { CREATE: 2, QUANTITY: 2, STATE: 1 },
          cmssy: { claimed: 5, succeeded: 5, sales: 2, stockDraws: 2 },
        },
        `A lost answer and two repeats must leave one stored sale and one stock draw per sale, and importing a sale must write nothing to the marketplace. ${SDK_SHAPE}`,
      );
    });

    it("stops a sale under the wrong seller account even when one token controls both", async (t) => {
      const world = openWorld(adapter, t);
      const shop = world.tenant();
      const run = shop.start();
      const mug = await publish(shop, run, "MUG-1");
      await setQuantity(shop, run, mug, 5);
      const sale = await shop.provider.buy(mug.offerId, 1);

      const wrong = world.tenant({
        account: 2,
        provider: shop.provider,
        registeredAs: shop.source.account + "-other",
      });
      await assert.rejects(wrong.start().importSale(sale.id));
      assert.deepEqual(
        wrong.sent("cmssy.sales.check").map((document) => document.source),
        [shop.source],
        "The key authorizes both sellers. Only the account ID resolved from the sale can identify this mix-up.",
      );
      assert.deepEqual(wrong.sent("cmssy.sales.import"), []);
      assert.equal(shop.sale(sale.id), null);
      assert.equal(shop.listing(mug.listingId).available, 10);
      assert.deepEqual(await wrong.effects(), {
        attempts: [],
        marketplace: {},
        cmssy: { claimed: 2, succeeded: 2 },
      });
    });

    it("refuses to overwrite a quantity that a sale changed after Cmssy last read it", async (t) => {
      const world = openWorld(adapter, t);
      const shop = world.tenant();
      const run = shop.start();
      const mug = await publish(shop, run, "MUG-1");
      await setQuantity(shop, run, mug, 5);
      assert.throws(
        () => shop.submit(mug.listingId, "UPDATE_STOCK", { quantity: 7 }),
        { code: "UNAVAILABLE" },
        "A write clears the sales watermark. Cmssy must wait for another reconciled reading.",
      );
      world.advance(1000);
      await run.observeStock({ listingId: mug.listingId, externalOfferId: mug.offerId });
      world.advance(1000);
      await shop.provider.buy(mug.offerId, 1);
      const commandId = shop.submit(mug.listingId, "UPDATE_STOCK", { quantity: 7 });
      await run.sync();

      const seen = await shop.provider.offer(mug.offerId);
      assert.equal(
        seen.quantity,
        4,
        `The offer shows ${seen.quantity} units. Cmssy approved 7 while it knew 5, one was sold since: the write has to be conditional on the version Cmssy saw, or the sold unit comes back.`,
      );
      assert.equal(shop.command(commandId).status, "REJECTED");
      assert.deepEqual(await shop.effects(), {
        attempts: ["CREATE", "QUANTITY", "QUANTITY"],
        marketplace: { CREATE: 1, QUANTITY: 1 },
        cmssy: { claimed: 3, succeeded: 2, rejected: 1 },
      });
    });

    it("keeps two workspaces on one seller account apart when their command IDs collide", async (t) => {
      const world = openWorld(adapter, t);
      const one = world.tenant({ workspace: 1 });
      const two = world.tenant({ workspace: 2, provider: one.provider });
      const first = queuePublish(one, "MUG-1");
      const second = queuePublish(two, "MUG-1");

      await one.start().sync();
      await two.start().sync();

      assert.deepEqual(
        [second.commandId, second.listingId, two.accountId],
        [first.commandId, first.listingId, one.accountId],
        "Precondition: both workspaces use the same account, listing and command IDs.",
      );
      const bound = [one.listing(first.listingId), two.listing(second.listingId)].map(
        (listing) => listing.offer?.externalOfferId,
      );
      assert.deepEqual(
        bound.toSorted(),
        (await one.offers()).map((offer) => offer.id).toSorted(),
        "Each workspace needs an offer of its own. A request key without the workspace makes the marketplace answer the second write with the first result.",
      );
      assert.equal(new Set(bound).size, 2);
      assert.deepEqual(
        [await one.effects(), await two.effects()],
        [
          {
            attempts: ["CREATE"],
            marketplace: { CREATE: 1 },
            cmssy: { claimed: 1, succeeded: 1 },
          },
          {
            attempts: ["CREATE"],
            marketplace: { CREATE: 1 },
            cmssy: { claimed: 1, succeeded: 1 },
          },
        ],
      );
    });
  });
}
