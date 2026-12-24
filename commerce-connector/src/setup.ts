import { api, type Api } from "./api.js";

// The steps an administrator takes once. All of them can also be done in the
// cmssy panel, except the test run and switching the checkout on.
export const LOGIN = /* GraphQL */ `
  mutation Login($input: LoginInput!) { auth { login(input: $input) { accessToken } } }`;
export const PRODUCT_MODEL = /* GraphQL */ `
  mutation ProductModel($labels: ProductStarterLabelsInput!) {
    model { createProductStarter(labels: $labels) { id slug } }
  }`;
export const PRODUCT = /* GraphQL */ `
  mutation Product($input: CreateModelRecordInput!) { record { create(input: $input) { id } } }`;
export const INTEGRATION = /* GraphQL */ `
  mutation Integration($name: String!, $scopes: [String!]!) {
    integration { create(name: $name, scopes: $scopes) { id revision } }
  }`;
export const ENABLE = /* GraphQL */ `
  mutation Enable($id: ID!, $revision: Int!) {
    integration { update(id: $id, revision: $revision, enabled: true) { id revision } }
  }`;
export const TOKEN = /* GraphQL */ `
  mutation Token($id: ID!, $revision: Int!, $scopes: [String!]!, $password: String) {
    integration {
      issueToken(id: $id, revision: $revision, name: "connector", scopes: $scopes, currentPassword: $password) { secret }
    }
  }`;
export const ENDPOINT = /* GraphQL */ `
  mutation Endpoint($input: CreateWebhookEndpointInput!) {
    webhook { create(input: $input) { secret endpoint { id } } }
  }`;
export const POOL = /* GraphQL */ `
  query Pool { inventory { pool { owner epoch revision frozen externalCheckout { active } } } }`;
export const FREEZE = /* GraphQL */ `
  mutation Freeze($revision: Int!) {
    inventory { configurePool(action: FREEZE, expectedRevision: $revision) { revision } }
  }`;
export const TRANSFER = /* GraphQL */ `
  mutation Transfer($revision: Int!, $integrationId: ID!) {
    inventory {
      configurePool(action: TRANSFER, expectedRevision: $revision, integrationId: $integrationId, reconciled: true, exclusive: true) {
        owner epoch revision
      }
    }
  }`;
export const QUALIFY = /* GraphQL */ `
  mutation Qualify($pair: String!, $single: String!) {
    inventory { startQualification(pairItem: $pair, singleItem: $single) { id status } }
  }`;
export const QUALIFICATION = /* GraphQL */ `
  query Qualification($id: ID!) {
    inventory { qualification(id: $id) { status passed failure { check reason } } }
  }`;
export const SELL = /* GraphQL */ `
  mutation Sell($revision: Int!, $id: ID!) {
    inventory {
      setExternalCheckout(expectedRevision: $revision, qualificationId: $id, exclusive: true) { externalCheckout { active } }
    }
  }`;

export const SCOPES = [
  "inventory:read",
  "inventory:sync",
  "inventory:confirm",
  "references:read",
  "references:write",
  "products:read",
  "orders:read",
  "events:read",
  "sales:import",
];

type Pool = { owner: string; epoch: number; revision: number; frozen: boolean; externalCheckout: { active: boolean } | null };

export const signIn = async (url: string, workspaceId: string, email: string, password: string) => {
  const { auth } = await api(url, {})<{ auth: { login: { accessToken: string } } }>(LOGIN, {
    input: { email, password },
  });
  return api(url, { authorization: `Bearer ${auth.login.accessToken}`, "x-workspace-id": workspaceId });
};

export async function createIntegration(admin: Api, input: { name: string; password: string; scopes?: string[] }) {
  const scopes = input.scopes ?? SCOPES;
  const { create } = (await admin<{ integration: { create: { id: string; revision: number } } }>(INTEGRATION, { name: input.name, scopes })).integration;
  const { update } = (await admin<{ integration: { update: { id: string; revision: number } } }>(ENABLE, create)).integration;
  const { issueToken } = (
    await admin<{ integration: { issueToken: { secret: string } } }>(TOKEN, { ...update, scopes, password: input.password })
  ).integration;
  return { integrationId: create.id, token: issueToken.secret };
}

export async function createEndpoint(admin: Api, integrationId: string, url: string) {
  const { webhook } = await admin<{ webhook: { create: { secret: string } } }>(ENDPOINT, {
    input: { url, events: ["inventory.command"], integrationId },
  });
  return { webhookSecret: webhook.create.secret };
}

export const pool = async (admin: Api) => (await admin<{ inventory: { pool: Pool } }>(POOL)).inventory.pool;

export async function handOverStock(admin: Api, integrationId: string) {
  const { owner, frozen, revision } = await pool(admin);
  if (owner === "EXTERNAL") return;
  if (!frozen) await admin(FREEZE, { revision });
  await admin(TRANSFER, { revision: (await pool(admin)).revision, integrationId });
}

export async function qualify(admin: Api, items: { pair: string; single: string }, wait: () => Promise<unknown>) {
  const { startQualification } = (
    await admin<{ inventory: { startQualification: { id: string } } }>(QUALIFY, items)
  ).inventory;
  for (;;) {
    const { qualification } = (
      await admin<{ inventory: { qualification: { status: string; failure: { check: string; reason: string } | null } } }>(
        QUALIFICATION,
        { id: startQualification.id },
      )
    ).inventory;
    if (qualification.status === "FAILED")
      throw new Error(`The connector failed ${qualification.failure?.check}: ${qualification.failure?.reason}`);
    if (qualification.status === "PASSED") break;
    await wait();
  }
  await admin(SELL, { revision: (await pool(admin)).revision, id: startQualification.id });
}
