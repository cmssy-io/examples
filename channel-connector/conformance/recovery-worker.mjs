import { createConnector, openJournal, openMarketplace, readConfig } from "../src/index.mjs";

const { dir, haltAt, now, signedInAs } = JSON.parse(process.env.RECOVERY_WORKER);
let at = now;
const clock = () => new Date(at);
const answers = new Map();
let asked = 0;
let journal;

const ask = (path, input) =>
  new Promise((resolve, reject) => {
    answers.set(++asked, { resolve, reject });
    process.send({ ask: asked, path, input });
  });
const remote = (group) =>
  new Proxy({}, { get: (_, name) => (input) => ask(group + "." + name, input) });
const faults = (point) => {
  process.send({ point });
  if (point === haltAt) return new Promise(() => process.send({ halted: point }));
};

try {
  const config = readConfig(process.env);
  journal = openJournal({ dir, scope: config.scope });
  const market = openMarketplace({ dir, scope: config.scope, clock, faults });
  const marketplace = {
    ...market,
    identity: () => ({ ...market.identity(), account: signedInAs }),
  };
  const connector = createConnector({
    config,
    clock,
    faults,
    journal,
    marketplace,
    cmssy: { listings: remote("listings"), sales: remote("sales") },
  });
  const work = {
    sync: () => connector.sync(),
    observeStock: (input) => connector.observeStock(input),
    importSale: (saleId) => connector.importSale(saleId),
    buy: ({ offerId, quantity }) => marketplace.buy(offerId, quantity),
  };
  process.on("message", async (message) => {
    at = message.now;
    if (message.answer) {
      const { resolve, reject } = answers.get(message.answer);
      answers.delete(message.answer);
      if (!message.error) return resolve(message.result);
      return reject(Object.assign(new Error(message.error.message), { code: message.error.code }));
    }
    if (message.close) {
      journal.close();
      return process.disconnect();
    }
    try {
      process.send({ done: message.call, result: await work[message.op](message.input) });
    } catch (error) {
      process.send({ done: message.call, error: error.message });
    }
  });
  await connector.verifyAccount();
  process.send({ ready: true });
} catch (error) {
  journal?.close();
  process.send({ failed: error.message }, () => process.disconnect());
}
