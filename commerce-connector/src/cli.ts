import { mkdirSync } from "node:fs";
import { api } from "./api.js";
import { mirror } from "./changes.js";
import { overHttp } from "./cmssy.js";
import { overSdk } from "./cmssy-sdk.js";
import { connector } from "./connector.js";
import { erp } from "./erp.js";
import { createEndpoint, createIntegration, handOverStock, PRODUCT, PRODUCT_MODEL, qualify, signIn } from "./setup.js";
import { store } from "./store.js";

const env = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in .env`);
  return value;
};
type Connection = {
  modelId: string;
  recordId: string;
  integrationId: string;
  token: string;
  webhookSecret: string;
  connected: boolean;
};

mkdirSync("data", { recursive: true });
const url = env("CMSSY_API_URL");
const saved = store<Partial<Connection>>("data/connection.json", {});
const system = erp("data/erp.json");
const ITEM = "MUG-1";
const TEST_ITEMS = { pair: "TEST-2", single: "TEST-1" };

const admin = () => signIn(url, env("CMSSY_WORKSPACE_ID"), env("CMSSY_EMAIL"), env("CMSSY_PASSWORD"));
// What a step made is saved at once, so `connect` goes on after a failure where
// it stopped.
const once = async (made: keyof Connection, make: () => Promise<Partial<Connection>>) => {
  if (saved.read()[made]) return saved.read();
  const result = await make();
  saved.write((state) => Object.assign(state, result));
  return saved.read();
};
const own = () => {
  const { token, webhookSecret, recordId } = saved.read();
  if (!token || !webhookSecret || !recordId) throw new Error("Run `pnpm run connect` first");
  const cmssy = process.env.CMSSY_CLIENT === "sdk"
    ? overSdk(url, token, webhookSecret)
    : overHttp(api(url, { authorization: `Bearer ${token}` }), webhookSecret);
  return { cmssy, recordId };
};

const commands: Record<string, () => Promise<void>> = {
  async connect() {
    if (saved.read().connected)
      throw new Error("Already connected. To start over, take a workspace without products and remove data/");
    const url = env("CONNECTOR_PUBLIC_URL");
    const call = await admin();
    const { modelId } = await once("modelId", async () => {
      const { model } = await call<{ model: { createProductStarter: { id: string } } }>(PRODUCT_MODEL, {
        labels: { model: "Products", name: "Name", sku: "SKU", price: "Price", inventory: "Stock", image: "Image", description: "Description" },
      });
      return { modelId: model.createProductStarter.id };
    });
    await once("recordId", async () => {
      const { record } = await call<{ record: { create: { id: string } } }>(PRODUCT, {
        input: { modelId, data: { name: "Mug", sku: ITEM, price: 1000 } },
      });
      return { recordId: record.create.id };
    });
    const { integrationId } = await once("token", () =>
      createIntegration(call, { name: "ERP", password: env("CMSSY_PASSWORD") }));
    await once("webhookSecret", () => createEndpoint(call, integrationId!, url));
    await handOverStock(call, integrationId!);
    const { cmssy, recordId } = own();
    await cmssy.bind({
      key: { externalType: "item", externalId: ITEM },
      target: { kind: "PRODUCT", id: recordId },
    });
    await once("connected", async () => {
      system.count(ITEM, 10);
      return { connected: true };
    });
    console.log("Connected. The keys are in data/connection.json. Next: pnpm start");
  },
  async start() {
    const { cmssy, recordId } = own();
    // A test run uses these units up, so every start puts them back.
    system.count(TEST_ITEMS.pair, 2);
    system.count(TEST_ITEMS.single, 1);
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
