import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { api, ApiError, type Api } from "../../src/api.js";
import { mirror } from "../../src/changes.js";
import { connector, type Mapping } from "../../src/connector.js";
import { erp, type Command } from "../../src/erp.js";
import { createConnection, handOverStock, PRODUCT, PRODUCT_MODEL, signIn } from "../../src/setup.js";

const BASE = process.env.CMSSY_BASE_URL ?? "http://localhost:4310";
const { hostname } = new URL(BASE);
if (!["localhost", "127.0.0.1", "[::1]"].includes(hostname))
  throw new Error("The acceptance test creates accounts and moves the clock. Run it against a local backend only.");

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
    (error: unknown) => (error instanceof ApiError ? String(error.details.reason ?? error.code) : Promise.reject(error)),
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
  const link = await createConnection(admin, {
    name: "ERP",
    url: `http://127.0.0.1:${port}/commands`,
    password: from.owner.password,
  });
  await handOverStock(admin, link.integrationId);
  const call = api(ADMIN, { authorization: `Bearer ${link.token}` });

  const faults = { loseReports: false };
  const reports: string[] = [];
  const boot = () => {
    // Read everything from the files again, as a restarted process would.
    const system = erp(path("erp.json"), now);
    const service = connector({
      api: call,
      erp: system,
      secret: link.webhookSecret,
      outboxPath: path("outbox.json"),
      mappings,
      port,
      now,
      beforeReport: ({ key }) => {
        reports.push(key);
        if (faults.loseReports) throw new Error("The connection broke");
      },
    });
    return { erp: system, service, copy: mirror(call, path("orders.json")) };
  };

  const store = (cartSession: string) =>
    api(`${BASE}/public/${from.organization.slug}/${slug}/graphql`, { "x-cart-session": cartSession });
  const order = async (quantity = 1, item: { recordId: string; variantSelections?: object } = { recordId }) => {
    const buyer = store(randomBytes(32).toString("hex"));
    await buyer("mutation($input:AddToCartInput!){cart{addItem(input:$input){id}}}", {
      input: { workspaceId, quantity, ...item },
    });
    const { cart } = await buyer<{ cart: { checkout: { id: string; accessToken: string; total: number } } }>(
      "mutation($input:CheckoutInput!){cart{checkout(input:$input){id accessToken total}}}",
      { input: { workspaceId, customerEmail: `${randomUUID()}@example.test`, acceptsPendingReservation: true } },
    );
    const { id, accessToken, total } = cart.checkout;
    const look = async () =>
      (
        await buyer<{
          public: {
            order: {
              byToken: {
                reservation: { status: string } | null;
                payment: { allowed: boolean; reason: string | null };
                items: { id: string }[];
              };
            };
          };
        }>(
          "query($ws:ID!,$id:ID!,$token:String!){public{order{byToken(workspaceId:$ws,orderId:$id,accessToken:$token){reservation{status} payment{allowed reason} items{id}}}}}",
          { ws: workspaceId, id, token: accessToken },
        )
      ).public.order.byToken;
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
  return { admin, call, workspaceId, recordId, shirtId, mappings, link, faults, reports, boot, order, operations, enable, path };
}
export type Shop = Awaited<ReturnType<typeof shop>>;
export type { Command };
