import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api, errorCode, type Api } from "../../src/api.js";
import { mirror } from "../../src/changes.js";
import { overHttp } from "../../src/cmssy.js";
import { overSdk } from "../../src/cmssy-sdk.js";
import { connector, type Mapping } from "../../src/connector.js";
import { httpBuyer, sdkBuyer } from "./buyer.js";
import { erp, type Command } from "../../src/erp.js";
import { createEndpoint, createIntegration, handOverStock, PRODUCT, PRODUCT_MODEL, signIn } from "../../src/setup.js";

const BASE = process.env.CMSSY_BASE_URL ?? "http://localhost:4310";
const { hostname } = new URL(BASE);
if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname))
  throw new Error("The acceptance test creates accounts and moves the clock. Run it against a local backend only.");

export const SDK = process.env.CMSSY_CLIENT === "sdk";
export const ADMIN = `${BASE}/graphql`;
const CLOCK = process.env.CLOCK_FILE;
let offset = 0;
export const now = () => Date.now() + offset;
export const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
export async function advance(ms: number) {
  if (!CLOCK) throw new Error("Set CLOCK_FILE for the backend and for this test");
  offset += ms;
  writeFileSync(CLOCK, String(offset));
  await pause(60);
}
// The two jobs that a deployed cmssy runs every few minutes.
export async function jobs() {
  for (const name of ["release-reservations", "sweep-webhooks"]) {
    const res = await fetch(`${BASE}/api/cron/${name}`, { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  }
}
export async function until<T>(what: string, read: () => Promise<T | null | undefined | false>, seconds = 20, every = 200): Promise<T> {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await pause(every)) {
    const value = await read();
    if (value) return value;
  }
  throw new Error(`Timed out: ${what}`);
}
export const code = (run: Promise<unknown>) =>
  run.then(
    () => "OK",
    (error: unknown) => {
      if (!errorCode(error)) return Promise.reject(error);
      const { code: name, reason, details } = error as { code: string; reason?: string; details?: { reason?: string } };
      return details?.reason ?? reason ?? name;
    },
  );

const SIGNUP = "mutation($input:SignupInput!){auth{signup(input:$input){accessToken}}}";
const ORGANIZATION = "mutation($name:String!){organization{create(input:{name:$name}){id slug}}}";
const WORKSPACE = "mutation($id:ID!,$name:String!){workspace{create(input:{organizationId:$id,name:$name}){id slug}}}";

export type Owner = { email: string; password: string };
export async function account() {
  const owner = { email: `owner-${randomUUID()}@example.test`, password: `Local-${randomUUID()}` };
  const { auth } = await api(ADMIN, {})<{ auth: { signup: { accessToken: string } } }>(SIGNUP, { input: owner });
  const call = api(ADMIN, { authorization: `Bearer ${auth.signup.accessToken}` });
  const { organization } = await call<{ organization: { create: { id: string; slug: string } } }>(ORGANIZATION, {
    name: `Shop ${randomUUID().slice(0, 8)}`,
  });
  return { owner, call, organization: organization.create };
}

export async function shop(
  from: Awaited<ReturnType<typeof account>>,
  name: string,
) {
  const { workspace } = await from.call<{ workspace: { create: { id: string; slug: string } } }>(WORKSPACE, {
    id: from.organization.id,
    name,
  });
  const { id: workspaceId, slug } = workspace.create;
  let session: Api = await signIn(ADMIN, workspaceId, from.owner.email, from.owner.password);
  let signedAt = now();
  // A session is short. Sign in again after the clock moved.
  const admin: Api = async (query, variables) => {
    if (now() - signedAt > 5 * 60_000) {
      session = await signIn(ADMIN, workspaceId, from.owner.email, from.owner.password);
      signedAt = now();
    }
    return session(query, variables);
  };
  const { model } = await admin<{ model: { createProductStarter: { id: string } } }>(PRODUCT_MODEL, {
    labels: { model: "Products", name: "Name", sku: "SKU", price: "Price", inventory: "Stock", image: "Image", description: "Description" },
  });
  const { record } = await admin<{ record: { create: { id: string } } }>(PRODUCT, {
    input: { modelId: model.createProductStarter.id, data: { name: "Mug", sku: "MUG-1", price: 1000 } },
  });
  const recordId = record.create.id;
  const shirts = await admin<{ model: { create: { id: string } } }>(
    "mutation($input:CreateModelDefinitionInput!){model{create(input:$input){id}}}",
    {
      input: {
        name: "Shirts",
        slug: "shirts",
        deliveryAccess: "public",
        fields: [
          { key: "name", label: { en: "Name" }, type: "text", required: true },
          { key: "size", label: { en: "Size" }, type: "select", options: ["s", "m"].map((value) => ({ value, label: { en: value } })) },
        ],
        product: { enabled: true, nameField: "name", variantAxes: ["size"] },
      },
    },
  );
  const shirt = await admin<{ record: { create: { id: string } } }>(PRODUCT, {
    input: { modelId: shirts.model.create.id, data: { name: "Shirt" } },
  });
  const shirtId = shirt.record.create.id;
  const sizes = await admin<{ product: { setVariants: { variants: { sku: string; variantId: string }[] } } }>(
    "mutation($input:SetProductVariantsInput!){product{setVariants(input:$input){variants{sku variantId}}}}",
    {
      input: {
        recordId: shirtId,
        variants: ["s", "m"].map((size) => ({ selections: { size }, price: 2000, sku: `SHIRT-${size.toUpperCase()}` })),
      },
    },
  );
  const mappings: Mapping[] = [
    { itemId: "MUG-1", target: { recordId } },
    ...sizes.product.setVariants.variants.map(({ sku, variantId }) => ({
      itemId: sku,
      target: { recordId: shirtId, variantId },
    })),
  ];

  await admin("mutation{siteConfig{updateCart(input:{reservationTtlMinutes:30}){id}}}");

  const dir = mkdtempSync(join(tmpdir(), "cmssy-connector-"));
  const path = (file: string) => join(dir, file);
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  const connection = await createIntegration(admin, { name: "ERP", password: from.owner.password });
  const link = {
    ...connection,
    ...(await createEndpoint(admin, connection.integrationId, `http://127.0.0.1:${port}/commands`)),
  };
  await handOverStock(admin, link.integrationId);

  const faults = { loseReports: false, loseAnswers: false };
  const answers: { key: string; status: string }[] = [];
  // Reads what cmssy saved for each report of this shop, and can lose that
  // answer on its way back. Both clients go through the global fetch.
  const send = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const response = await send(url, init);
    const body = typeof init?.body === "string" ? init.body : "";
    if (!body.includes("reportExternalOperation(") || !body.includes(workspaceId)) return response;
    const { data } = (await response.clone().json()) as {
      data?: { order?: { reportExternalOperation: { key: string; status: string } } | null };
    };
    if (!data?.order) return response;
    answers.push(data.order.reportExternalOperation);
    if (faults.loseAnswers) throw new TypeError("fetch failed");
    return response;
  };
  const cmssy = SDK
    ? overSdk(ADMIN, link.token, link.webhookSecret)
    : overHttp(api(ADMIN, { authorization: `Bearer ${link.token}` }), link.webhookSecret);

  const reports: string[] = [];
  const commands: Command[] = [];
  // What cmssy answered to the reports of one operation, repeated ones included.
  const recorded = (orderId: string, action: Command["action"]) => {
    const keys = commands.filter((c) => c.orderId === orderId && c.action === action).map(({ key }) => key);
    return answers.filter(({ key }) => keys.includes(key));
  };
  const boot = () => {
    // Read everything from the files again, as a restarted process would.
    const system = erp(path("erp.json"), now);
    const { handle } = system;
    system.handle = (command) => {
      commands.push(command);
      return handle(command);
    };
    const service = connector({
      cmssy,
      erp: system,
      outboxPath: path("outbox.json"),
      mappings,
      port,
      now,
      beforeReport: ({ key }) => {
        reports.push(key);
        if (faults.loseReports) throw new Error("The connection broke");
      },
    });
    return { erp: system, service, copy: mirror(cmssy, path("orders.json")) };
  };

  const order = async (quantity = 1, item: { recordId: string; variantSelections?: Record<string, string> } = { recordId }) => {
    const address = { base: BASE, organization: from.organization.slug, workspace: slug, workspaceId };
    const buyer = (SDK ? sdkBuyer : httpBuyer)(address, randomBytes(32).toString("hex"));
    await buyer.add({ quantity, ...item });
    const { id, accessToken, total } = await buyer.checkout(`${randomUUID()}@example.test`);
    const look = () => buyer.look(id, accessToken);
    const is = (...statuses: string[]) =>
      until(`order ${id} to be ${statuses}`, async () => {
        const status = (await look()).reservation?.status ?? "";
        return statuses.includes(status) && status;
      }, 20, 700);
    return { id, total, look, is };
  };
  const enable = async (enabled: boolean) => {
    const { integration } = await admin<{ integration: { list: { id: string; revision: number }[] } }>(
      "query{integration{list{id revision}}}",
    );
    const { id, revision } = integration.list.find((item) => item.id === link.integrationId)!;
    await admin(
      "mutation($id:ID!,$revision:Int!,$enabled:Boolean!){integration{update(id:$id,revision:$revision,enabled:$enabled){id}}}",
      { id, revision, enabled },
    );
  };
  const operations = async (orderId: string) =>
    (
      await admin<{ order: { openExternalOperations: { items: { orderId: string; commands: { key: string; action: string; status: string }[] }[] } } }>(
        "query{order{openExternalOperations(first:100){items{orderId commands{key action status}}}}}",
      )
    ).order.openExternalOperations.items.find((o) => o.orderId === orderId)?.commands ?? [];
  return { admin, cmssy, workspaceId, recordId, shirtId, mappings, link, faults, reports, recorded, boot, order, operations, enable, path };
}
export type Shop = Awaited<ReturnType<typeof shop>>;
export type { Command };
