import { mkdirSync } from "node:fs";
import { api } from "./api.js";
import { mirror } from "./changes.js";
import { overHttp } from "./cmssy.js";
import { overSdk } from "./cmssy-sdk.js";
import { connector } from "./connector.js";
import { erp } from "./erp.js";
import { createConnection, handOverStock, PRODUCT, PRODUCT_MODEL, qualify, signIn } from "./setup.js";
import { store } from "./store.js";

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in .env`);
  return value;
};
type Connection = { token: string; webhookSecret: string; recordId: string };

mkdirSync("data", { recursive: true });
const url = env("CMSSY_API_URL");
const saved = store<Partial<Connection>>("data/connection.json", {});
const system = erp("data/erp.json");
const ITEM = "MUG-1";
const TEST_ITEMS = { pair: "TEST-2", single: "TEST-1" };

const admin = () => signIn(url, env("CMSSY_WORKSPACE_ID"), env("CMSSY_EMAIL"), env("CMSSY_PASSWORD"));
const own = () => {
  const { token, webhookSecret, recordId } = saved.read();
  if (!token || !webhookSecret || !recordId) throw new Error("Run `pnpm connect` first");
  const cmssy = process.env.CMSSY_CLIENT === "sdk"
    ? overSdk(url, token, webhookSecret)
    : overHttp(api(url, { authorization: `Bearer ${token}` }), webhookSecret);
  return { cmssy, recordId };
};

const commands: Record<string, () => Promise<void>> = {
  async connect() {
    if (saved.read().token) throw new Error("Already connected. Remove data/connection.json to start over");
    const call = await admin();
    const { model } = await call<{ model: { createProductStarter: { id: string } } }>(PRODUCT_MODEL, {
      labels: { model: "Products", name: "Name", sku: "SKU", price: "Price", inventory: "Stock", image: "Image", description: "Description" },
    });
    const { record } = await call<{ record: { create: { id: string } } }>(PRODUCT, {
      input: { modelId: model.createProductStarter.id, data: { name: "Mug", sku: ITEM, price: 1000 } },
    });
    const recordId = record.create.id;
    const connection = await createConnection(call, {
      name: "ERP",
      url: env("CONNECTOR_PUBLIC_URL"),
      password: env("CMSSY_PASSWORD"),
    });
    saved.write((state) => Object.assign(state, { ...connection, recordId }));
    await handOverStock(call, connection.integrationId);
    await own().cmssy.bind({
      key: { externalType: "item", externalId: ITEM },
      target: { kind: "PRODUCT", id: recordId },
    });
    system.count(ITEM, 10);
    system.count(TEST_ITEMS.pair, 2);
    system.count(TEST_ITEMS.single, 1);
    console.log("Connected. The keys are in data/connection.json. Next: pnpm start");
  },
  async start() {
    const { cmssy, recordId } = own();
    const service = connector({
      cmssy,
      erp: system,
      outboxPath: "data/outbox.json",
      mappings: [{ itemId: ITEM, target: { recordId } }],
      port: Number(process.env.PORT ?? 8787),
      log: console.log,
    });
    console.log(`Listening on port ${await service.start()}`);
    const pass = () =>
      service.recover().then(service.syncStock).catch((error: unknown) => console.log(`next pass: ${String(error)}`));
    await pass();
    setInterval(pass, 60_000);
  },
  async qualify() {
    await qualify(await admin(), TEST_ITEMS, () => new Promise((done) => setTimeout(done, 5_000)));
    console.log("The connector passed. The shop sells from the ERP now.");
  },
  async changes() {
    const copy = mirror(own().cmssy, "data/orders.json");
    console.log(await copy.catchUp(), Object.values(copy.orders()));
  },
};

const command = commands[process.argv[2] ?? ""];
if (!command) throw new Error(`Use one of: ${Object.keys(commands).join(", ")}`);
await command();
